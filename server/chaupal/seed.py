"""Fill a local database with made-up members and posts, so there's something to look at.

    python -m chaupal.seed            # adds the sample data
    python -m chaupal.seed --reset    # deletes the database first

Everything here is invented. Never put real people's names, enrolment numbers or keys
in this file.
"""

import argparse
import json
import os
import secrets
import time

from .config import Settings
from .events import sign_event
from .store import Store

# handle, role, display name, about
MEMBERS = [
    (
        "maths-dept",
        "department",
        "Department of Mathematics",
        "Notices from the department office.",
    ),
    ("quizclub", "club", "Quiz Club", "Quizzes every other Friday. Everyone welcome."),
    ("astroclub", "club", "Astronomy Club", "Night sky sessions on the roof when it's clear."),
    ("neem-bhawan", "bhawan", "Neem Bhawan", "Mess menus, sports and bhawan news."),
    ("meera", "student", "Meera", "2nd year. Likes quizzes and long walks."),
    ("dev", "student", "Dev", "1st year. Still learning where everything is."),
]

# handle, minutes ago, text, tags
POSTS = [
    (
        "maths-dept",
        30,
        "The mid-sem schedule is unchanged. Please ignore the screenshot going "
        "around that says it was postponed: it did not come from this office.",
        [["t", "midsem"]],
    ),
    (
        "quizclub",
        90,
        "General quiz this Friday, 6 pm, LHC. Teams of two, no registration.",
        [["t", "quiz"]],
    ),
    ("neem-bhawan", 180, "Tonight's dinner: rajma chawal, jeera aloo and kheer.", [["t", "mess"]]),
    ("meera", 200, "Anyone up for the quiz on Friday? Need a teammate.", []),
    (
        "astroclub",
        600,
        "Clear skies tonight. Meet at the roof at 9 pm, bring a jacket.",
        [["t", "astro"]],
    ),
    ("dev", 900, "How do I get from the hospital to the library? Asking for a friend (me).", []),
]


def seed(store: Store) -> dict[str, str]:
    """Add the sample data. Returns each handle's secret key (hex)."""
    keys = {}
    now = int(time.time())
    for handle, role, name, about in MEMBERS:
        secret = secrets.token_hex(32)
        profile = sign_event(secret, 0, _profile(name, about), created_at=now - 24 * 60 * 60)
        store.add_member(profile["pubkey"], handle, role)
        store.add_event(profile)
        keys[handle] = secret

    for handle, minutes_ago, text, tags in POSTS:
        store.add_event(sign_event(keys[handle], 1, text, tags, now - minutes_ago * 60))
    return keys


def _profile(name: str, about: str) -> str:
    return json.dumps({"name": name, "about": about})


def main() -> None:
    parser = argparse.ArgumentParser(description="Add made-up members and posts.")
    parser.add_argument("--reset", action="store_true", help="delete the database first")
    args = parser.parse_args()

    settings = Settings.from_env()
    if args.reset and os.path.exists(settings.db_path):
        os.remove(settings.db_path)

    store = Store(settings.db_path)
    if store.members():
        raise SystemExit(
            f"{settings.db_path} already has members. Run with --reset to start again."
        )
    keys = seed(store)
    store.close()

    print(f"Added {len(MEMBERS)} members and {len(POSTS)} posts to {settings.db_path}.")
    print("To post as one of them, paste their key into the web app's 'I have a key' box:")
    for handle, secret in keys.items():
        print(f"  {handle:<12} {secret}")


if __name__ == "__main__":
    main()
