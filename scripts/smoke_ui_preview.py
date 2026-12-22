"""Run with python -m scripts.smoke_ui_preview. Uses only in-process HTTP."""

import unittest
from base64 import b64decode
from time import monotonic

from fastapi.testclient import TestClient

from scripts.ui_preview import create_app

API = "/api/v1"
PASSWORD = "PreviewOnly123"
GIF = b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")


class PreviewSmokeTest(unittest.TestCase):
    def client(self, scenario="normal"):
        client = TestClient(create_app(scenario), follow_redirects=False)
        self.addCleanup(client.close)
        return client

    def login(self, client, role):
        response = client.post(f"{API}/auth/login", json={
            "username": f"demo_{role.lower()}", "password": PASSWORD,
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["user"]["role"], role)
        return response.json()

    def test_pages_and_roles(self):
        client = self.client()
        for path in ("/", "/login", "/register", "/static/js/app.js"):
            self.assertEqual(client.get(path).status_code, 200, path)
        self.assertEqual(client.get("/complaints").headers["location"], "/login")
        for role in ("STUDENT", "STAFF", "ADMIN", "VIEWER"):
            with self.subTest(role=role):
                tokens = self.login(client, role)
                self.assertEqual(client.get(f"{API}/auth/me").json()["role"], role)
                pages = {
                    "/complaints": True,
                    "/complaints/1": True,
                    "/complaints/new": role != "VIEWER",
                    "/dashboard": role != "STUDENT",
                    "/admin/rules": role == "ADMIN",
                    "/admin/models": role == "ADMIN",
                }
                queue = client.get("/complaints").text
                for path, allowed in pages.items():
                    page = client.get(path)
                    self.assertEqual(page.status_code, 200, path)
                    self.assertIn(f'"role": "{role}"', page.text)
                    self.assertEqual("Access unavailable" not in page.text, allowed, path)
                    if path != "/complaints/1":
                        self.assertEqual(f'href="{path}"' in queue, allowed, path)
                if role != "ADMIN":
                    self.assertEqual(client.get(f"{API}/admin/reference-data").status_code, 403)
                    self.assertEqual(client.post(f"{API}/ml/retrain").status_code, 403)
                if role == "VIEWER":
                    self.assertEqual(client.post(f"{API}/complaints", json={
                        "subject": "Viewer ticket", "description": "That role cannot file a complaint.",
                    }).status_code, 403)
                    self.assertEqual(client.post(f"{API}/complaints/1/comments", json={"body": "Viewer comment"}).status_code, 403)
                    self.assertEqual(client.post(f"{API}/complaints/1/attachments", files={
                        "file": ("viewer.gif", GIF, "image/gif"),
                    }).status_code, 201)
                self.assertEqual(client.get("/logout").headers["location"], "/")
                self.assertEqual(client.get(f"{API}/auth/me", headers={
                    "Authorization": f"Bearer {tokens['access_token']}",
                }).status_code, 401)

    def test_student_workflow(self):
        client = self.client()
        self.login(client, "STUDENT")
        payload = dict(subject="Leaking pipe near room 210", description="Water is dripping from the pipe.")
        suggestion = client.post(f"{API}/ml/classify", json=payload)
        self.assertEqual(suggestion.json()["predicted_category_code"], "PLUMBING")
        result = client.post(f"{API}/complaints", json=payload)
        self.assertEqual(result.status_code, 201, result.text)
        complaint_id = result.json()["complaint"]["complaint_id"]
        detail = f"{API}/complaints/{complaint_id}"
        filtered = client.get(f"{API}/complaints", params={"search": "room 210", "status_id": 1}).json()
        self.assertEqual([row["complaint_id"] for row in filtered["items"]], [complaint_id])
        self.assertEqual(client.get(detail).json()["subject"], payload["subject"])
        self.assertEqual(client.get(f"{API}/complaints/3").status_code, 404)
        self.assertEqual(client.get(f"{API}/dashboard/summary").status_code, 403)
        self.assertEqual(client.post(f"{detail}/comments", json={"body": "Still leaking"}).status_code, 201)
        upload = client.post(f"{detail}/attachments", files={"file": ("leak.gif", GIF, "image/gif")})
        self.assertEqual(upload.status_code, 201, upload.text)
        self.assertEqual(client.get(upload.json()["url"]).content, GIF)
        self.assertEqual(client.get(f"{detail}/attachments").json()["items"][0]["file_name"], "leak.gif")
        invalid = client.post(f"{detail}/attachments", files={"file": ("fake.png", b"text", "image/png")})
        self.assertEqual(invalid.status_code, 415)
        events = client.get(f"{detail}/timeline").json()["events"]
        self.assertEqual([event["event_type"] for event in events],
                         ["COMPLAINT_CREATED", "COMMENT_ADDED", "ATTACHMENT_ADDED"])
        attachment_id = upload.json()["attachment_id"]
        self.assertEqual(client.delete(f"{detail}/attachments/{attachment_id}").status_code, 204)
        self.assertEqual(client.get(detail).json()["attachment_count"], 0)

    def test_registration_and_refresh(self):
        client = self.client()
        registration = {
            "username": "preview_new", "full_name": "Preview Student",
            "email": "preview_new@example.com", "password": PASSWORD,
        }
        self.assertEqual(client.post(f"{API}/auth/register", json=registration).status_code, 201)
        self.assertEqual(client.post(f"{API}/auth/register", json=registration).status_code, 409)
        login = client.post(f"{API}/auth/login", json={
            "username": registration["email"], "password": PASSWORD,
        }).json()
        client.cookies.clear()
        refresh = client.post(f"{API}/auth/refresh", json={"refresh_token": login["refresh_token"]})
        self.assertEqual(refresh.json()["user"]["role"], "STUDENT")
        self.assertEqual(client.get(f"{API}/complaints").json()["total"], 0)

    def test_admin_changes_and_missing_routes(self):
        client = self.client()
        self.login(client, "ADMIN")
        route = f"{API}/complaints/2"
        staff = next(row for row in client.get(f"{API}/admin/reference-data").json()["staff"] if row["name"] == "Demo Staff")
        assigned = client.post(f"{route}/assign", json={"staff_id": staff["staff_id"]})
        self.assertEqual(assigned.json()["status_code"], "ASSIGNED")
        self.assertEqual(client.post(f"{route}/status", json={"status_id": 5}).status_code, 422)
        result = client.post(f"{route}/status", json={"status_id": 5, "remark": "Restored access"})
        self.assertEqual(result.json()["status_code"], "RESOLVED")
        self.assertEqual(client.get(f"{API}/dashboard/summary").json()["resolved_complaints"], 2)
        self.assertTrue(client.get(f"{API}/dashboard/breakdown").json()["by_status"])
        self.assertEqual(client.get(f"{API}/dashboard/hybrid-stats").json()["postgres_complaints"], 3)
        rule = client.post(f"{API}/admin/rules", json={
            "rule_type": "KEYWORD", "category_id": 3, "keyword": "outage", "priority_id": 4,
        })
        self.assertEqual(rule.status_code, 201, rule.text)
        probe = dict(category_id=3, description="There is a network outage")
        self.assertEqual(client.post(f"{API}/admin/rules/preview", json=probe).json()["priority_id"], 4)
        self.assertEqual(client.post(f"{API}/admin/rules/{rule.json()['rule_id']}/deactivate").status_code, 204)
        self.assertEqual(client.post(f"{API}/admin/rules/preview", json=probe).json()["priority_id"], 2)
        self.assertEqual(client.post(f"{API}/ml/retrain").status_code, 200)
        self.assertTrue(client.get(f"{API}/ml/models").json()[0]["is_active"])
        for request in (
            client.get(f"{route}/assignments"),
            client.post(f"{route}/assign/1/unassign"),
            client.post(f"{API}/ml/models/1/activate"),
        ):
            self.assertEqual(request.status_code, 404)
            self.assertIn("no preview handler", request.json()["detail"])
        self.assertEqual(client.delete(route).status_code, 204)
        self.assertEqual(client.get(route).status_code, 404)

    def test_empty_slow_and_error_scenarios(self):
        empty = self.client("empty")
        self.login(empty, "ADMIN")
        self.assertEqual(empty.get(f"{API}/complaints").json()["items"], [])
        self.assertEqual(empty.get(f"{API}/dashboard/summary").json()["total_complaints"], 0)
        self.assertEqual(empty.get(f"{API}/ml/models").json(), [])
        slow = self.client("slow")
        self.login(slow, "STUDENT")
        started = monotonic()
        self.assertEqual(slow.get(f"{API}/complaints").status_code, 200)
        self.assertGreaterEqual(monotonic() - started, 1.4)
        error = self.client("error")
        self.login(error, "STUDENT")
        self.assertEqual(error.get("/complaints").status_code, 200)
        self.assertEqual(error.get(f"{API}/complaints").status_code, 503)


if __name__ == "__main__":
    unittest.main(verbosity=2)
