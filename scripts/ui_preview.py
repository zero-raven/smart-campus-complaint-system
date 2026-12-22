"""Loopback-only frontend preview. Run with Uvicorn and a single worker."""

import asyncio
from collections import Counter
from os import getenv
from pathlib import Path
from secrets import token_urlsafe
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import JSONResponse

from backend.core.permissions import (
    Action, Role, Scope, UserContext, can_mutate_complaint, can_view_complaint, is_allowed, require_action, scope_for,
)
from backend.schemas.auth import LoginRequest, RefreshRequest, RegisterRequest, TokenResponse, UserResponse
from backend.schemas.complaint import (
    AssignRequest, CategoryChangeRequest, CommentRequest, ComplaintCreateRequest,
    ComplaintCreateResponse, ComplaintListResponse, ComplaintResponse, DepartmentChangeRequest,
    PriorityChangeRequest, StatusChangeRequest,
)
from scripts.ui_preview_data import (
    CATEGORIES, DEPARTMENTS, PRIORITIES, REFERENCES, RULE_TYPES, STATUSES, TRANSITIONS,
    PreviewData, classification_category, lookup, new_user, now,
)

ROOT = Path(__file__).resolve().parents[1]
COOKIE = "campus_preview_session"
SCENARIOS = ("normal", "empty", "slow", "error")
MAX_PHOTO_BYTES = 5 * 1024 * 1024
PAGES = {
    "/": ("index.html", "landing"),
    "/login": ("auth/login.html", "login"),
    "/register": ("auth/register.html", "register"),
    "/complaints": ("complaints/list.html", "complaints"),
    "/complaints/new": ("complaints/new.html", "new_complaint"),
    "/complaints/{complaint_id:int}": ("complaints/detail.html", "complaints"),
    "/dashboard": ("dashboard/index.html", "dashboard"),
    "/admin/rules": ("admin/rules.html", "admin_rules"),
    "/admin/models": ("admin/models.html", "admin_models"),
}


class ClassifyRequest(BaseModel):
    subject: str = Field(default="", max_length=200)
    description: str = Field(min_length=3)


class RuleCreate(BaseModel):
    rule_type: str
    category_id: int | None = None
    dept_id: int | None = None
    keyword: str | None = Field(default=None, max_length=120)
    priority_id: int | None = None
    match_weight: int = Field(default=0, ge=0, le=1000)
    is_active: bool = True


class RulePreview(BaseModel):
    category_id: int
    description: str = Field(min_length=1)


def image_type(data):
    for signature, mime in (
        (b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG\r\n\x1a\n", "image/png"),
        (b"GIF87a", "image/gif"), (b"GIF89a", "image/gif"),
    ):
        if data.startswith(signature):
            return mime
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:8] == b"ftyp" and data[8:12].lower() in (
        b"heic", b"heix", b"hevc", b"heim", b"heis", b"heif", b"mif1",
    ):
        return "image/heic"
    raise HTTPException(415, "Unsupported image type")


def user_context(user):
    return UserContext(**{key: user[key] for key in ("user_id", "role", "dept_id", "staff_id", "username")})


def create_app(scenario="normal"):
    if scenario not in SCENARIOS:
        raise ValueError(f"CAMPUS_PREVIEW_SCENARIO must be one of {', '.join(SCENARIOS)}")
    data = PreviewData(empty=scenario == "empty")
    app = FastAPI(title="Smart Campus UI Preview")
    templates = Jinja2Templates(directory=str(ROOT / "backend" / "templates"))
    templates.env.globals["app_name"] = "Smart Campus Complaint Management System"
    templates.env.globals.update(workspace_allowed=is_allowed, WorkspaceAction=Action)
    app.mount("/static", StaticFiles(directory=ROOT / "backend" / "static"), name="static")
    api = APIRouter(prefix="/api/v1")

    @app.middleware("http")
    async def preview_scenario(request: Request, call_next):
        if request.url.path.startswith("/api/v1/") and not request.url.path.startswith("/api/v1/auth/"):
            if scenario == "slow":
                await asyncio.sleep(1.5)
            elif scenario == "error":
                return JSONResponse({"detail": "Simulated preview API failure"}, status_code=503)
        response = await call_next(request)
        response.headers["X-Campus-Preview"] = "stub"
        return response

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        detail = exc.detail
        if exc.status_code == 404 and detail == "Not Found" and request.url.path.startswith("/api/v1/"):
            detail = "This API route has no preview handler. Check the request URL in Network."
        return JSONResponse({"detail": detail}, status_code=exc.status_code, headers=exc.headers)

    def session_user(token, token_index=0):
        for username, tokens in data.sessions.items():
            if token == tokens[token_index]:
                return data.users[username]
        return None

    async def current_user(request: Request):
        user = session_user(request.cookies.get(COOKIE))
        if user is None:
            scheme, _, token = request.headers.get("authorization", "").partition(" ")
            if scheme.lower() == "bearer":
                user = session_user(token)
        if user is None:
            raise HTTPException(401, "Sign in with a demo preview account")
        return user

    User = Annotated[dict, Depends(current_user)]

    async def admin_user(user: User):
        require_action(user["role"], Action.MANAGE_RULES)
        return user

    Admin = Annotated[dict, Depends(admin_user)]

    async def complaint(complaint_id: int, user: User):
        row = lookup(data.complaints, complaint_id, "Complaint")
        if not can_view_complaint(user_context(user), row["reported_by"], row["dept_id"]):
            raise HTTPException(404, "Complaint not found")
        return row

    Complaint = Annotated[dict, Depends(complaint)]

    def check_mutation(row, user, action):
        if not can_mutate_complaint(user_context(user), row["reported_by"], row["dept_id"], action):
            raise HTTPException(403, "This role cannot change this complaint")

    def token_response(user, response):
        username = user["username"]
        if username not in data.sessions:
            data.sessions[username] = (token_urlsafe(24), token_urlsafe(24))
        access, refresh = data.sessions[username]
        response.set_cookie(COOKIE, access, httponly=True, samesite="lax")
        return dict(access_token=access, refresh_token=refresh, expires_in=3600, user=user)

    @api.post("/auth/login", response_model=TokenResponse)
    async def login(payload: LoginRequest, response: Response):
        identifier = payload.username.strip().lower()
        user = data.users.get(identifier)
        if user is None:
            user = next((entry for entry in data.users.values() if entry["email"].lower() == identifier), None)
        if user is None or data.passwords[user["username"]] != payload.password:
            raise HTTPException(401, "Invalid preview username or password")
        return token_response(user, response)

    @api.post("/auth/refresh", response_model=TokenResponse)
    async def refresh(payload: RefreshRequest, response: Response):
        user = session_user(payload.refresh_token, token_index=1)
        if user is None:
            raise HTTPException(401, "Invalid preview session")
        return token_response(user, response)

    @api.post("/auth/register", response_model=UserResponse, status_code=201)
    async def register(payload: RegisterRequest):
        if payload.username in data.users or any(
            user["email"].lower() == payload.email.lower() for user in data.users.values()
        ):
            raise HTTPException(409, "Username or email already registered")
        user = new_user(next(data.ids["user"]), payload.username, payload.full_name,
                        payload.email, usn=payload.usn)
        data.users[payload.username] = user
        data.passwords[payload.username] = payload.password
        return user

    @api.get("/auth/me", response_model=UserResponse)
    async def me(user: User):
        return user

    @app.get("/logout")
    async def logout(request: Request):
        user = session_user(request.cookies.get(COOKIE))
        if user:
            del data.sessions[user["username"]]
        response = RedirectResponse("/", status_code=302)
        response.delete_cookie(COOKIE)
        return response

    @api.post("/auth/logout", status_code=204)
    async def api_logout(request: Request):
        redirect = await logout(request)
        return Response(status_code=204, headers={"set-cookie": redirect.headers["set-cookie"]})

    @api.get("/reference/all")
    async def all_references():
        return REFERENCES

    @api.get("/reference/{resource}")
    async def reference(resource: str):
        return {"items": TRANSITIONS if resource == "transitions" else lookup(REFERENCES, resource, "Reference")}

    def visible_rows(user, action):
        scope = scope_for(user["role"], action)
        rows = data.complaints.values()
        if scope == Scope.ALL:
            return list(rows)
        if scope == Scope.DEPARTMENT:
            return [row for row in rows if row["dept_id"] == user["dept_id"]]
        return [row for row in rows if row["reported_by"] == user["user_id"]]

    @api.get("/complaints", response_model=ComplaintListResponse)
    async def complaints(
        user: User, status_id: int | None = None, category_id: int | None = None,
        dept_id: int | None = None, priority_id: int | None = None,
        search: Annotated[str | None, Query(max_length=200)] = None,
        page: Annotated[int, Query(ge=1)] = 1, page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    ):
        filters = dict(status_id=status_id, category_id=category_id, dept_id=dept_id, priority_id=priority_id)
        query = (search or "").casefold()
        rows = [
            row for row in visible_rows(user, Action.VIEW_ALL_COMPLAINTS)
            if all(value is None or row[key] == value for key, value in filters.items())
            and (not query or any(query in row[key].casefold() for key in ("subject", "description", "ticket_no")))
        ]
        rows.sort(key=lambda row: row["created_at"], reverse=True)
        start = (page - 1) * page_size
        return dict(items=rows[start:start + page_size], total=len(rows), page=page, page_size=page_size)

    @api.post("/complaints", response_model=ComplaintCreateResponse, status_code=201)
    async def create_complaint(payload: ComplaintCreateRequest, user: User):
        require_action(user["role"], Action.CREATE_COMPLAINT)
        category = classification_category(payload.subject, payload.description)
        suggestion = data.suggestion(category, payload.description)
        row = data.create_complaint(
            user, payload.subject, payload.description,
            suggestion["category_id"] if payload.category_id is None else payload.category_id,
            suggestion["priority_id"] if payload.priority_id is None else payload.priority_id,
            suggestion["dept_id"] if payload.dept_id is None else payload.dept_id,
            payload.free_location, payload.channel,
        )
        row["is_user_overridden"] = any(
            getattr(payload, key) not in (None, suggestion[key])
            for key in ("category_id", "priority_id", "dept_id")
        )
        row["category_confidence"] = suggestion["confidence"]
        return dict(complaint=row, suggestion=suggestion, allow_override=True, sync_pending=False)

    @api.get("/complaints/{complaint_id}", response_model=ComplaintResponse)
    async def complaint_detail(row: Complaint):
        return row

    @api.get("/complaints/{complaint_id}/timeline")
    async def timeline(complaint_id: int, row: Complaint):
        return dict(complaint_id=complaint_id, status_history=data.history[complaint_id],
                    events=data.events[complaint_id])

    @api.get("/complaints/{complaint_id}/history")
    async def history(complaint_id: int, row: Complaint):
        return data.history[complaint_id]

    @api.post("/complaints/{complaint_id}/comments", status_code=201)
    async def comment(payload: CommentRequest, row: Complaint, user: User):
        check_mutation(row, user, Action.COMMENT)
        data.event(row, "COMMENT_ADDED", user, body=payload.body)
        return dict(detail="Comment added", complaint_id=row["complaint_id"])

    @api.post("/complaints/{complaint_id}/status", response_model=ComplaintResponse)
    async def change_status(payload: StatusChangeRequest, row: Complaint, user: User):
        check_mutation(row, user, Action.TRANSITION_STATUS)
        if payload.status_id == row["status_id"]:
            raise HTTPException(409, "Complaint is already in that status")
        if payload.status_id not in STATUSES:
            raise HTTPException(422, "Unknown status")
        requires_remark = payload.status_id in (5, 6)
        if user["role"] == "ADMIN":
            requires_remark = requires_remark or payload.status_id == 7
        else:
            transition = next((
                item for item in TRANSITIONS
                if item["from_status_id"] == row["status_id"] and item["to_status_id"] == payload.status_id
            ), None)
            if transition is None:
                raise HTTPException(409, "Illegal status transition")
            if user["role"] != transition["required_role"]:
                raise HTTPException(403, "This transition requires a different role")
            requires_remark = requires_remark or transition["requires_remark"]
        if requires_remark and not (payload.remark or "").strip():
            raise HTTPException(422, "A remark is required for this status change")
        data.set_status(row, payload.status_id, user, payload.remark)
        return row

    def change_reference(row, user, items, item_id, label, fields, remark):
        check_mutation(row, user, Action.TRANSITION_STATUS)
        if item_id == row[fields[0]]:
            raise HTTPException(409, f"Complaint already has that {label.lower()}")
        if item_id not in items:
            raise HTTPException(422, f"Unknown {label.lower()}")
        item = items[item_id]
        row.update({key: item[key] for key in fields}, updated_at=now())
        data.event(row, f"{label.upper()}_CHANGED", user, remark=remark)
        return row

    @api.post("/complaints/{complaint_id}/priority", response_model=ComplaintResponse)
    async def change_priority(payload: PriorityChangeRequest, row: Complaint, user: User):
        return change_reference(row, user, PRIORITIES, payload.priority_id, "Priority",
                                ("priority_id", "priority_code", "sla_hours"), payload.remark)

    @api.post("/complaints/{complaint_id}/category", response_model=ComplaintResponse)
    async def change_category(payload: CategoryChangeRequest, row: Complaint, user: User):
        return change_reference(row, user, CATEGORIES, payload.category_id, "Category",
                                ("category_id", "category_name"), payload.remark)

    @api.post("/complaints/{complaint_id}/department", response_model=ComplaintResponse)
    async def change_department(payload: DepartmentChangeRequest, row: Complaint, user: Admin):
        return change_reference(row, user, DEPARTMENTS, payload.dept_id, "Department",
                                ("dept_id", "dept_name"), payload.remark)

    @api.post("/complaints/{complaint_id}/assign", response_model=ComplaintResponse)
    async def assign(payload: AssignRequest, row: Complaint, user: User):
        check_mutation(row, user, Action.ASSIGN)
        assignee = next((staff for staff in data.users.values() if staff["staff_id"] == payload.staff_id), None)
        if assignee is None:
            raise HTTPException(422, "Staff member not found")
        if assignee["dept_id"] != row["dept_id"] and user["role"] != "ADMIN":
            raise HTTPException(403, "Staff member belongs to another department")
        row.update(assigned_to=assignee["staff_id"], assigned_to_name=assignee["full_name"], updated_at=now())
        if row["status_id"] != 3:
            data.set_status(row, 3, user, payload.remark)
        data.event(row, "ASSIGNED", user, remark=payload.remark)
        return row

    @api.delete("/complaints/{complaint_id}", status_code=204)
    async def delete_complaint(complaint_id: int, row: Complaint, user: Admin):
        del data.complaints[complaint_id]
        for related in (data.events, data.history, data.attachments):
            related.pop(complaint_id, None)

    @api.get("/complaints/{complaint_id}/attachments")
    async def attachments(complaint_id: int, row: Complaint):
        return {"items": [item for item, _ in reversed(data.attachments[complaint_id].values())]}

    @api.post("/complaints/{complaint_id}/attachments", status_code=201)
    async def upload(complaint_id: int, user: User, file: Annotated[UploadFile, File()]):
        if (file.size or 0) > MAX_PHOTO_BYTES:
            raise HTTPException(413, "Image is larger than 5 MB")
        content = await file.read(MAX_PHOTO_BYTES + 1)
        if len(content) > MAX_PHOTO_BYTES:
            raise HTTPException(413, "Image is larger than 5 MB")
        row = await complaint(complaint_id, user)
        items = data.attachments[complaint_id]
        if len(items) >= 3:
            raise HTTPException(409, "A complaint can have up to three photos")
        mime = image_type(content)
        attachment_id = next(data.ids["attachment"])
        filename = (file.filename or "photo").replace("\\", "/").rsplit("/", 1)[-1]
        item = dict(
            attachment_id=attachment_id, file_name=filename, content_type=mime,
            file_size=len(content),
            url=f"/api/v1/complaints/{complaint_id}/attachments/{attachment_id}/content",
        )
        items[attachment_id] = (dict(item, uploaded_at=now(), uploaded_by=user["user_id"]), content)
        row["attachment_count"] = len(items)
        data.event(row, "ATTACHMENT_ADDED", user, **item, processed=False)
        return dict(item, processed=False)

    @api.get("/complaints/{complaint_id}/attachments/{attachment_id}/content")
    async def photo(complaint_id: int, attachment_id: int, row: Complaint):
        item, content = lookup(data.attachments[complaint_id], attachment_id, "Attachment")
        return Response(content, media_type=item["content_type"], headers={"X-Content-Type-Options": "nosniff"})

    @api.delete("/complaints/{complaint_id}/attachments/{attachment_id}", status_code=204)
    async def remove_photo(complaint_id: int, attachment_id: int, row: Complaint, user: User):
        if user["user_id"] != row["reported_by"] and user["role"] != "ADMIN":
            raise HTTPException(403, "Only the reporter or an administrator may delete an attachment")
        items = data.attachments[complaint_id]
        lookup(items, attachment_id, "Attachment")
        del items[attachment_id]
        row["attachment_count"] = len(items)

    @api.post("/ml/classify")
    async def classify(payload: ClassifyRequest, user: User):
        category = classification_category(payload.subject, payload.description)
        suggestion = data.suggestion(category, payload.description)
        return dict(
            predicted_category_id=category, predicted_category_code=suggestion["category_code"],
            confidence=suggestion["confidence"], top_k=suggestion["top_k"],
            suggested_priority_id=suggestion["priority_id"], suggested_dept_id=suggestion["dept_id"],
            matched_rules=suggestion["matched_rules"], priority_source=suggestion["priority_source"],
            model_version=None, is_fallback=True, inference_ms=0.0,
        )

    @api.get("/ml/models")
    async def models(user: User):
        return data.models

    @api.post("/ml/retrain")
    async def retrain(user: Admin):
        for model in data.models:
            model["is_active"] = False
        model_id = max((model["model_id"] for model in data.models), default=0) + 1
        data.models.insert(0, dict(
            model_id=model_id, version=f"preview-retrain-{model_id}", algorithm="LinearSVC",
            accuracy=0.92, macro_f1=0.89, train_samples=480, test_samples=120, is_active=True,
            trained_at=now().isoformat(),
        ))
        return {"detail": "Preview only: a synthetic model was added."}

    async def dashboard_rows(user: User):
        require_action(user["role"], Action.VIEW_DASHBOARD)
        return visible_rows(user, Action.VIEW_DASHBOARD)

    DashboardRows = Annotated[list, Depends(dashboard_rows)]

    @api.get("/dashboard/summary")
    async def summary(rows: DashboardRows):
        by_status = Counter(row["status_code"] for row in rows)
        resolved = sum(by_status[code] for code in ("RESOLVED", "CLOSED", "REJECTED"))
        durations = [
            (row["resolved_at"] - row["created_at"]).total_seconds() / 3600
            for row in rows if row["resolved_at"]
        ]
        return dict(
            total_complaints=len(rows), by_status=by_status, open_complaints=len(rows) - resolved,
            resolved_complaints=resolved, resolution_rate=round(resolved / len(rows) * 100, 2) if rows else 0.0,
            avg_resolution_hours=round(sum(durations) / len(durations), 2) if durations else None,
        )

    @api.get("/dashboard/breakdown")
    async def breakdown(rows: DashboardRows):
        fields = dict(category="category_name", priority="priority_code",
                      department="dept_name", status="status_code")
        return {
            f"by_{name}": [dict(label=label, count=total) for label, total in
                           Counter(row[field] for row in rows).most_common()]
            for name, field in fields.items()
        }

    @api.get("/dashboard/hybrid-stats")
    async def hybrid_stats(rows: DashboardRows):
        return dict(postgres_complaints=len(data.complaints),
                    mongo_events=sum(map(len, data.events.values())), outbox_pending=0)

    @api.get("/admin/users")
    async def users(user: Admin, role: Role | None = None):
        return [dict(account, last_login_at=None) for account in data.users.values()
                if role is None or account["role"] == role]

    @api.get("/admin/reference-data")
    async def admin_references(user: Admin):
        return dict(
            categories=[dict(id=c["category_id"], code=c["category_code"], name=c["category_name"])
                        for c in CATEGORIES.values()],
            departments=[dict(id=d["dept_id"], code=d["dept_code"], name=d["dept_name"])
                         for d in DEPARTMENTS.values()],
            priorities=[dict(id=p["priority_id"], code=p["priority_code"], rank=p["priority_rank"],
                             sla_hours=p["sla_hours"]) for p in PRIORITIES.values()],
            staff=[dict(staff_id=s["staff_id"], dept_id=s["dept_id"], name=s["full_name"], designation=None)
                   for s in data.users.values() if s["staff_id"]],
            rule_types=RULE_TYPES,
        )

    @api.get("/admin/rules")
    async def rules(user: Admin, rule_type: str | None = None, active_only: bool = False):
        return [rule for rule in data.rules.values() if (not rule_type or rule["rule_type"] == rule_type)
                and (not active_only or rule["is_active"])]

    @api.post("/admin/rules", status_code=201)
    async def create_rule(payload: RuleCreate, user: Admin):
        if payload.rule_type not in RULE_TYPES:
            raise HTTPException(422, "Unknown rule type")
        if payload.category_id is None and payload.dept_id is None:
            raise HTTPException(422, "Choose a category or department")
        if payload.rule_type == "KEYWORD" and (not payload.keyword or payload.category_id is None):
            raise HTTPException(422, "Keyword rules require a keyword and category")
        if payload.rule_type == "CATEGORY_DEFAULT" and payload.category_id is None:
            raise HTTPException(422, "Category default rules require a category")
        if payload.rule_type == "DEPARTMENT_DEFAULT" and payload.dept_id is None:
            raise HTTPException(422, "Department default rules require a department")
        rule = payload.model_dump()
        for field, items, label in (
            ("category", CATEGORIES, "Category"), ("dept", DEPARTMENTS, "Department"),
            ("priority", PRIORITIES, "Priority"),
        ):
            item_id = rule[f"{field}_id"]
            code = f"{field}_code"
            rule[code] = lookup(items, item_id, label)[code] if item_id is not None else None
        rule_id = next(data.ids["rule"])
        rule["rule_id"] = rule_id
        data.rules[rule_id] = rule
        return rule

    @api.post("/admin/rules/{rule_id}/deactivate", status_code=204)
    async def deactivate_rule(rule_id: int, user: Admin):
        lookup(data.rules, rule_id, "Rule")["is_active"] = False

    @api.post("/admin/rules/preview")
    async def preview_rule(payload: RulePreview, user: Admin):
        return data.suggestion(payload.category_id, payload.description)

    app.include_router(api)

    async def render(request: Request):
        template, active_page = PAGES[request.scope["route"].path]
        token = request.cookies.get(COOKIE)
        user = session_user(token)
        if user is None and active_page not in ("landing", "login", "register"):
            return RedirectResponse("/login", status_code=302)
        page_user = {key: user[key] for key in (
            "user_id", "username", "email", "full_name", "role", "dept_id", "dept_name", "usn",
        )} if user else None
        return templates.TemplateResponse(request=request, name=template, context={
            "active_page": active_page, "user": page_user, "access_token": token if user else None,
            **request.path_params,
        })

    for path in PAGES:
        app.add_api_route(path, render, methods=["GET"], include_in_schema=False)

    return app


app = create_app(getenv("CAMPUS_PREVIEW_SCENARIO", "normal"))
