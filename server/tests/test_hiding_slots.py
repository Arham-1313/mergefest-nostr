"""Reporting and hiding profiles and calendar events, which can be replaced by a new version."""

import json
from datetime import datetime, timedelta, timezone

from chaupal.events import public_key, sign_event

IST = timezone(timedelta(hours=5, minutes=30))
START = int(datetime(2026, 12, 18, 18, 0, tzinfo=IST).timestamp())


def profile(secret, name, created_at):
    return sign_event(secret, 0, json.dumps({"name": name}), [], created_at=created_at)


def calendar_event(secret, title, created_at):
    tags = [["d", "quiz-1"], ["title", title], ["start", str(START)], ["location", "LHC"]]
    return sign_event(secret, 31923, "", tags, created_at=created_at)


def report(reporter, event, reason="profanity"):
    """A report as the web app sends it: the event, its slot, and its author."""
    d = next((t[1] for t in event["tags"] if t[0] == "d"), "")
    tags = [
        ["e", event["id"], reason],
        ["a", f"{event['kind']}:{event['pubkey']}:{d}"],
        ["p", event["pubkey"]],
    ]
    return sign_event(reporter, 1984, "", tags)


def query_kind(store, kind, author):
    return store.query([{"kinds": [kind], "authors": [author]}], 10)


def test_admins_see_reports_on_a_profile_and_an_event(store, new_key, member_key):
    author = new_key()
    store.add_member(public_key(author), "quizclub", "club")
    abusive = profile(author, "abusive name", 1765000100)
    event = calendar_event(author, "Offensive title", 1765000100)
    store.add_event(abusive)
    store.add_event(event)
    store.add_event(report(member_key, abusive))
    store.add_event(report(new_key(), event, "spam"))

    reported = {item["post"]["kind"]: item for item in store.reported_posts()}
    assert reported[0]["post"]["id"] == abusive["id"]
    assert reported[0]["reasons"] == ["profanity"]
    assert reported[31923]["post"]["id"] == event["id"]
    assert not reported[0]["hidden"] and not reported[31923]["hidden"]


def test_a_report_still_counts_after_the_author_edits(store, new_key, member_key):
    author = new_key()
    first = profile(author, "abusive name", 1765000100)
    store.add_event(first)
    store.add_event(report(member_key, first))
    edited = profile(author, "still abusive", 1765000200)
    store.add_event(edited)

    [item] = store.reported_posts()
    # The admin sees the latest version, since that's what everyone else sees.
    assert item["post"]["id"] == edited["id"]


def test_a_hidden_profile_is_gone_and_a_new_version_stays_hidden(store, new_key):
    author = new_key()
    key = public_key(author)
    first = profile(author, "abusive name", 1765000100)
    store.add_event(first)
    assert store.set_hidden(first["id"], True)
    assert query_kind(store, 0, key) == []

    # The author publishes a new version, hoping to get around the hide.
    newer = profile(author, "another abusive name", 1765000200)
    store.add_event(newer)
    assert query_kind(store, 0, key) == []
    assert store.is_event_hidden(newer)

    # Restoring brings back the latest version.
    assert store.set_hidden(newer["id"], False)
    assert query_kind(store, 0, key) == [newer]


def test_a_hidden_event_leaves_the_calendar_feed_and_stays_out_after_an_edit(
    client, store, new_key
):
    author = new_key()
    store.add_member(public_key(author), "quizclub", "club")
    event = calendar_event(author, "Offensive title", 1765000100)
    store.add_event(event)
    assert "Offensive title" in client.get("/calendar/quizclub.ics").text

    assert store.set_hidden(event["id"], True)
    ics = client.get("/calendar/quizclub.ics").text
    assert "BEGIN:VEVENT" not in ics

    edited = calendar_event(author, "Still offensive", 1765000200)
    store.add_event(edited)
    assert "BEGIN:VEVENT" not in client.get("/calendar/quizclub.ics").text

    assert store.set_hidden(edited["id"], False)
    restored = client.get("/calendar/quizclub.ics").text
    assert "Still offensive" in restored and "Offensive title" not in restored


def test_the_calendar_feed_falls_back_to_the_handle_when_the_profile_is_hidden(
    client, store, new_key
):
    author = new_key()
    store.add_member(public_key(author), "quizclub", "club")
    name = profile(author, "Rude Name", 1765000100)
    store.add_event(name)
    store.add_event(calendar_event(author, "Quiz night", 1765000100))
    assert "Rude Name" in client.get("/calendar/quizclub.ics").text

    store.set_hidden(name["id"], True)
    ics = client.get("/calendar/quizclub.ics").text
    assert "Rude Name" not in ics
    assert "quizclub (Chaupal)" in ics


def test_a_new_version_of_a_hidden_profile_is_not_sent_live(client, store, member_key):
    first = profile(member_key, "abusive name", 1765000100)
    store.add_event(first)
    store.set_hidden(first["id"], True)

    with client.websocket_connect("/") as reader, client.websocket_connect("/") as writer:
        reader.send_text(json.dumps(["REQ", "live", {"kinds": [0, 1], "limit": 0}]))
        assert json.loads(reader.receive_text())[0] == "EOSE"

        newer = profile(member_key, "another abusive name", 1765000200)
        writer.send_text(json.dumps(["EVENT", newer]))
        assert json.loads(writer.receive_text())[2] is True
        post = sign_event(member_key, 1, "a normal post")
        writer.send_text(json.dumps(["EVENT", post]))
        assert json.loads(writer.receive_text())[2] is True

        # The hidden profile never arrives; the next thing the reader gets is the post.
        message = json.loads(reader.receive_text())
        assert message[0] == "EVENT" and message[2]["id"] == post["id"]


def test_hiding_a_post_still_works(store, member_key):
    post = sign_event(member_key, 1, "a post")
    store.add_event(post)
    assert store.set_hidden(post["id"], True)
    assert store.query([{"kinds": [1]}], 10) == []
    assert store.set_hidden(post["id"], False)
    assert store.query([{"kinds": [1]}], 10) == [post]
