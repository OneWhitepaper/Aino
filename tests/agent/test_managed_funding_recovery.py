"""A funding refusal stops once, without poisoning the next explicit chat turn."""

from tui_gateway import server
from tests.tui_gateway.test_managed_model_agent import managed_gateway as _managed_gateway

managed_gateway = _managed_gateway


def test_funding_refusal_then_budget_restored_resumes_same_session(managed_gateway):
    f = managed_gateway
    sid = f.create()["session_id"]
    f.bind(sid, context_window=256000)
    session = server._sessions[sid]
    f.response_status["Bearer fixture-secret-one"] = (403, "FUNDING_UNAVAILABLE")

    f.submit(sid, "Read the fixture after funding is authorized.")

    terminal = [e["params"]["payload"] for e in f.chat.events
                if e.get("params", {}).get("type") == "message.complete"][-1]
    assert terminal["status"] == "error"
    assert terminal["error_surface"]["code"] == "managed_funding_unavailable"
    assert terminal["error_surface"]["layer"] == "billing"
    assert terminal["error_surface"]["retryable"] is False
    assert len(f.requests) == 1, "refused funding must not replay or switch providers"
    first_operation = {k.lower(): v for k, v in f.request_headers[0].items()}["x-aino-operation-id"]
    before = f.db.messages.read_transcript(session["session_key"])
    assert before[-1].display_metadata["error_surface"]["code"] == "managed_funding_unavailable"

    # Simulate only the server budget changing. Keep the same session, device
    # credential, model binding, and persisted conversation; do not re-auth.
    del f.response_status["Bearer fixture-secret-one"]
    f.submit(sid, "Funding is restored. Read the fixture now.")

    terminal = [e["params"]["payload"] for e in f.chat.events
                if e.get("params", {}).get("type") == "message.complete"][-1]
    assert terminal["status"] != "error"
    assert "Local model finished." in terminal["text"]
    assert len(f.requests) == 3, "one refusal followed by one tool roundtrip"
    assert all(auth == "Bearer fixture-secret-one" for _, auth, _ in f.requests)
    assert all(body["model"] == "fixture-upstream" for _, _, body in f.requests)
    assert all({k.lower(): v for k, v in h.items()}["x-aino-operation-id"] != first_operation
               for h in f.request_headers[1:])
    assert any(m.get("role") == "tool" for m in f.requests[-1][2]["messages"])
    after = f.db.messages.read_transcript(session["session_key"])
    assert any(row.content == "Read the fixture after funding is authorized." for row in after)
    assert any("fixture file content" in str(row.content) for row in after)
    assert after[-1].content == "Local model finished."
