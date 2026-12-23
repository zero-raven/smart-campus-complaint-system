"""Synthetic, in-memory data for the localhost UI preview."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from itertools import count

from fastapi import HTTPException


def now():
    return datetime.now(timezone.utc)


STATUSES = {
    index: dict(status_id=index, status_code=code, status_name=label,
                sort_order=index, is_terminal=code in {"CLOSED", "REJECTED"})
    for index, (code, label) in enumerate((
        ("SUBMITTED", "Submitted"), ("TRIAGED", "Triaged"), ("ASSIGNED", "Assigned"),
        ("IN_PROGRESS", "In Progress"), ("RESOLVED", "Resolved"), ("CLOSED", "Closed"),
        ("REJECTED", "Rejected"),
    ), start=1)
}
PRIORITIES = {
    index: dict(priority_id=index, priority_code=code, priority_name=code.title(),
                priority_rank=index, sla_hours=hours)
    for index, (code, hours) in enumerate(
        (("LOW", 168), ("MEDIUM", 72), ("HIGH", 24), ("CRITICAL", 4)), start=1
    )
}
CATEGORIES = {
    1: dict(category_id=1, category_code="ELECTRICAL", category_name="Electrical"),
    2: dict(category_id=2, category_code="PLUMBING", category_name="Plumbing"),
    3: dict(category_id=3, category_code="NETWORK", category_name="Network / IT"),
}
DEPARTMENTS = {
    1: dict(dept_id=1, dept_code="HOSTEL", dept_name="Hostel Maintenance"),
    2: dict(dept_id=2, dept_code="IT", dept_name="IT & Network Infrastructure"),
}
TRANSITIONS = [
    dict(from_status_id=source, to_status_id=target, required_role=role, requires_remark=remark)
    for source, target, role, remark in (
        (1, 2, "STAFF", False), (1, 7, "STAFF", True), (2, 3, "STAFF", False),
        (2, 7, "STAFF", True), (3, 4, "STAFF", False), (3, 2, "ADMIN", True),
        (4, 5, "STAFF", True), (4, 3, "ADMIN", True), (5, 6, "STUDENT", False),
        (5, 4, "ADMIN", True),
    )
]
REFERENCES = {
    "statuses": list(STATUSES.values()), "priorities": list(PRIORITIES.values()),
    "categories": list(CATEGORIES.values()), "departments": list(DEPARTMENTS.values()),
}
RULE_TYPES = ("CATEGORY_DEFAULT", "DEPARTMENT_DEFAULT", "PRIORITY_OVERRIDE", "KEYWORD")
DEMO_PASSWORD = "PreviewOnly123"


def lookup(rows, item_id, label):
    if item_id not in rows:
        raise HTTPException(404, f"{label} not found")
    return rows[item_id]


def new_user(user_id, username, full_name, email, role="STUDENT", dept_id=None, usn=None):
    return dict(
        user_id=user_id, username=username, email=email, full_name=full_name, role=role,
        dept_id=dept_id, dept_name=DEPARTMENTS[dept_id]["dept_name"] if dept_id else None,
        staff_id=user_id if dept_id else None, usn=usn, is_active=True, created_at=now(),
    )


def classification_category(subject, description):
    text = f"{subject} {description}".lower()
    if any(word in text for word in ("wifi", "wi-fi", "network", "internet")):
        return 3
    if any(word in text for word in ("leak", "water", "pipe", "drain")):
        return 2
    return 1


class PreviewData:
    def __init__(self, empty=False):
        self.ids = {kind: count(1) for kind in ("user", "complaint", "rule", "attachment")}
        self.users = {}
        self.passwords = {}
        self.sessions = {}
        self.complaints = {}
        self.events = defaultdict(list)
        self.history = defaultdict(list)
        self.attachments = defaultdict(dict)
        self.rules = {}
        self.models = []
        for role, dept_id in (("STUDENT", None), ("STAFF", 1), ("ADMIN", 1), ("VIEWER", None)):
            username = f"demo_{role.lower()}"
            self.users[username] = new_user(
                next(self.ids["user"]), username, f"Demo {role.title()}",
                f"{username}@example.com", role, dept_id,
                usn="DEMO001" if role == "STUDENT" else None,
            )
            self.passwords[username] = DEMO_PASSWORD
        if empty:
            return

        self.rules[1] = dict(
            rule_id=next(self.ids["rule"]), rule_type="KEYWORD", category_id=2,
            category_code="PLUMBING", dept_id=1, dept_code="HOSTEL", keyword="flood",
            priority_id=4, priority_code="CRITICAL", match_weight=10, is_active=True,
        )
        self.models = [
            dict(model_id=1, version="preview-v2", algorithm="LinearSVC", accuracy=0.92,
                 macro_f1=0.89, train_samples=480, test_samples=120, is_active=True,
                 trained_at=now().isoformat()),
            dict(model_id=2, version="preview-v1", algorithm="LinearSVC", accuracy=None,
                 macro_f1=None, train_samples=240, test_samples=60, is_active=False,
                 trained_at=None),
        ]
        student, staff = self.users["demo_student"], self.users["demo_staff"]
        leak = self.create_complaint(
            student, "Water leaking in the hostel stairwell",
            "Water is pooling beside the stairs and spreading into the hallway.",
            2, 3, 1, "Hostel A, third floor",
        )
        leak.update(assigned_to=staff["staff_id"], assigned_to_name=staff["full_name"])
        self.set_status(leak, 3, staff, "Assigned to maintenance")
        self.set_status(leak, 4, staff, "Inspection started")
        self.event(leak, "COMMENT_ADDED", staff, body="The maintenance team is on site.")
        self.create_complaint(
            student, "Intermittent Wi-Fi in the library reading room",
            ("The wireless connection drops repeatedly near the far end of the reading room. "
             "It reconnects after a minute, but the same thing happens during group work. ") * 5,
            3, 2, 2,
        )
        light = self.create_complaint(
            staff, "Flickering light near the noticeboard",
            "The light above the noticeboard has been replaced.", 1, 1, 1, "Hostel A lobby",
        )
        light["created_at"] -= timedelta(days=2)
        self.set_status(light, 5, staff, "Replaced the light")

    def create_complaint(self, user, subject, description, category_id, priority_id, dept_id,
                         location=None, channel="WEB"):
        category = lookup(CATEGORIES, category_id, "Category")
        priority = lookup(PRIORITIES, priority_id, "Priority")
        department = lookup(DEPARTMENTS, dept_id, "Department")
        complaint_id = next(self.ids["complaint"])
        row = dict(
            complaint_id=complaint_id, ticket_no=f"PREVIEW-{complaint_id:04d}",
            subject=subject, description=description,
            category_id=category_id, category_name=category["category_name"],
            priority_id=priority_id, priority_code=priority["priority_code"],
            sla_hours=priority["sla_hours"], dept_id=dept_id, dept_name=department["dept_name"],
            reported_by=user["user_id"], reporter_name=user["full_name"], location_name=location,
            channel=channel, created_at=now(), assigned_to=None, assigned_to_name=None,
            updated_at=None, resolved_at=None, attachment_count=0, is_user_overridden=False,
            category_confidence=None,
        )
        self.set_status(row, 1, user)
        self.complaints[complaint_id] = row
        return row

    def event(self, row, event_type, user, **payload):
        self.events[row["complaint_id"]].append(dict(
            complaint_id=row["complaint_id"], ticket_no=row["ticket_no"],
            event_type=event_type, occurred_at=now(), schema_version=1, metadata={},
            actor={key: user[key] for key in ("user_id", "username", "role")}, payload=payload,
        ))

    def set_status(self, row, status_id, user, remark=None):
        status = lookup(STATUSES, status_id, "Status")
        old_id, old_code = row.get("status_id"), row.get("status_code")
        row.update({key: status[key] for key in ("status_id", "status_code", "status_name")})
        if old_id is not None:
            row["updated_at"] = now()
        if status_id in (5, 6):
            row["resolved_at"] = now()
        else:
            row["resolved_at"] = None
        history = self.history[row["complaint_id"]]
        history.append(dict(
            history_id=len(history) + 1, old_status_id=old_id, new_status_code=row["status_code"],
            new_status_name=row["status_name"], remarks=remark, changed_at=now(),
        ))
        self.event(
            row, "STATUS_CHANGED" if old_id else "COMPLAINT_CREATED", user,
            from_status_code=old_code, to_status_code=row["status_code"], remark=remark,
        )

    def suggestion(self, category_id, description):
        category = lookup(CATEGORIES, category_id, "Category")
        dept_id = 2 if category_id == 3 else 1
        matching = [
            rule for rule in self.rules.values() if rule["is_active"] and rule["priority_id"]
            and rule["category_id"] in (None, category_id) and rule["dept_id"] in (None, dept_id)
            and (not rule["keyword"] or rule["keyword"].lower() in description.lower())
        ]
        rule = max(matching, key=lambda item: item["match_weight"], default=None)
        priority = PRIORITIES[rule["priority_id"] if rule else 2]
        return dict(
            **category, dept_id=dept_id, dept_name=DEPARTMENTS[dept_id]["dept_name"],
            priority_id=priority["priority_id"], priority_code=priority["priority_code"],
            priority_name=priority["priority_name"], confidence=0.85,
            top_k=[dict(label=category["category_code"], category_id=category_id, score=0.85)],
            matched_rules=[dict(type=rule["rule_type"], keyword=rule["keyword"])] if rule else [],
            priority_source=rule["rule_type"].lower() if rule else "category_default",
        )
