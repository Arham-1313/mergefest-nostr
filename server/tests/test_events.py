import time

from chaupal.events import check_event, event_id, sign_event


def test_signed_event_is_valid(new_key):
    event = sign_event(new_key(), 1, "hello")
    assert check_event(event) is None


def test_id_matches_other_nostr_software():
    # Worked out with nostr-tools (the JavaScript library the web app uses), so a change
    # to event_id() that breaks compatibility with other Nostr software makes this fail.
    # The content has quotes, a newline, Hindi and a dash because those are easy to get wrong.
    content = 'Rajma "chawal"\n\u0939\u093f\u0902\u0926\u0940 \u2014 ok'
    assert event_id("a" * 64, 1700000000, 1, [["t", "mess"]], content) == (
        "6b5ff6df414d6b01bfaf6bed0362d7628e919cfe82d7b7f29945dadc176b956d"
    )


def test_changed_content_is_caught(new_key):
    event = sign_event(new_key(), 1, "Mid-sem schedule is unchanged.")
    event["content"] = "Mid-sem postponed to Monday."
    assert check_event(event) == "id does not match the event's contents"


def test_signature_from_another_key_is_caught(new_key):
    event = sign_event(new_key(), 1, "hello")
    other = sign_event(new_key(), 1, "hello", created_at=event["created_at"])
    event["sig"] = other["sig"]
    assert check_event(event) == "bad signature"


def test_missing_field(new_key):
    event = sign_event(new_key(), 1, "hello")
    del event["tags"]
    assert "exactly these fields" in check_event(event)


def test_wrong_types(new_key):
    event = sign_event(new_key(), 1, "hello")
    assert check_event({**event, "kind": "1"}) == "kind must be a whole number"
    assert check_event({**event, "kind": True}) == "kind must be a whole number"
    assert check_event({**event, "tags": [["t", 5]]}) == "tags must be a list of lists of strings"
    assert check_event({**event, "id": event["id"].upper()}).startswith("id must be")


def test_future_event_is_refused(new_key):
    event = sign_event(new_key(), 1, "from the future", created_at=int(time.time()) + 3600)
    assert check_event(event) == "created_at is too far in the future"
