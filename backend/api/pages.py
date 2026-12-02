"""HTML page routes (Jinja2 server-rendered UI).

API endpoints live under /api/v1. These routes serve the browser-facing pages.
"""

from __future__ import annotations

from fastapi import APIRouter, Cookie, Depends, Request, Response
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.orm import Session

from backend.core.database import get_db
from backend.core.deps import get_current_user_from_cookie
from backend.models.people import AppUser, Staff

router = APIRouter(include_in_schema=False)


@router.get("/", response_class=HTMLResponse)
def landing_page(request: Request):
    """Public landing page - no authentication required."""
    return request.app.state.templates.TemplateResponse(
        request=request, name="index.html", context={"active_page": "landing"}
    )


def _user_to_dict(user: AppUser, db: Session) -> dict | None:
    """Convert an AppUser model to a JSON-serialisable dict."""
    if user is None:
        return None
    staff = db.query(Staff).filter(Staff.user_id == user.user_id).one_or_none()
    dept_id = staff.dept_id if staff else None
    dept_name = staff.department.dept_name if staff and staff.department else None
    return {
        "user_id": user.user_id,
        "username": user.username,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "dept_id": dept_id,
        "dept_name": dept_name,
        "usn": user.usn,
    }


@router.get("/login", response_class=HTMLResponse)
def login_page(request: Request):
    return request.app.state.templates.TemplateResponse(
        request=request, name="auth/login.html", context={"active_page": "login"}
    )


@router.get("/register", response_class=HTMLResponse)
def register_page(request: Request):
    return request.app.state.templates.TemplateResponse(
        request=request, name="auth/register.html", context={"active_page": "register"}
    )


@router.get("/complaints", response_class=HTMLResponse)
def complaints_page(
    request: Request,
    user=Depends(get_current_user_from_cookie),
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(None, alias="access_token"),
):
    return request.app.state.templates.TemplateResponse(
        request=request,
        name="complaints/list.html",
        context={"active_page": "complaints", "user": _user_to_dict(user, db), "access_token": access_token},
    )


@router.get("/complaints/new", response_class=HTMLResponse)
def new_complaint_page(
    request: Request,
    user=Depends(get_current_user_from_cookie),
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(None, alias="access_token"),
):
    return request.app.state.templates.TemplateResponse(
        request=request,
        name="complaints/new.html",
        context={"active_page": "new_complaint", "user": _user_to_dict(user, db), "access_token": access_token},
    )


@router.get("/complaints/{complaint_id}", response_class=HTMLResponse)
def complaint_detail_page(
    request: Request,
    complaint_id: int,
    user=Depends(get_current_user_from_cookie),
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(None, alias="access_token"),
):
    return request.app.state.templates.TemplateResponse(
        request=request,
        name="complaints/detail.html",
        context={"active_page": "complaints", "complaint_id": complaint_id, "user": _user_to_dict(user, db), "access_token": access_token},
    )


@router.get("/dashboard", response_class=HTMLResponse)
def dashboard_page(
    request: Request,
    user=Depends(get_current_user_from_cookie),
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(None, alias="access_token"),
):
    return request.app.state.templates.TemplateResponse(
        request=request,
        name="dashboard/index.html",
        context={"active_page": "dashboard", "user": _user_to_dict(user, db), "access_token": access_token},
    )


@router.get("/admin/rules", response_class=HTMLResponse)
def admin_rules_page(
    request: Request,
    user=Depends(get_current_user_from_cookie),
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(None, alias="access_token"),
):
    """Triage rule editor.

    Exists so "configurable rules" is demonstrable through the browser and not
    only through curl on the JSON API.
    """
    return request.app.state.templates.TemplateResponse(
        request=request, name="admin/rules.html", context={"active_page": "admin_rules", "user": _user_to_dict(user, db), "access_token": access_token}
    )


@router.get("/admin/models", response_class=HTMLResponse)
def admin_models_page(
    request: Request,
    user=Depends(get_current_user_from_cookie),
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(None, alias="access_token"),
):
    """Model registry showing the metrics actually measured at training time."""
    return request.app.state.templates.TemplateResponse(
        request=request, name="admin/models.html", context={"active_page": "admin_models", "user": _user_to_dict(user, db), "access_token": access_token}
    )


@router.get("/logout", response_class=RedirectResponse, include_in_schema=False)
def logout_page(response: Response):
    """Clear the access token cookie and redirect to home."""
    response.delete_cookie(key="access_token", path="/", httponly=True, samesite="lax")
    return RedirectResponse(url="/", status_code=302)
