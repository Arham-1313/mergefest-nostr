from chaupal.events import check_event
from chaupal.seed import MEMBERS, POSTS, seed


def test_seed_adds_valid_signed_data(store):
    keys = seed(store)
    assert set(keys) == {handle for handle, *_ in MEMBERS}
    events = store.query([{}], 100)
    assert len(events) == len(MEMBERS) + len(POSTS)
    assert all(check_event(event) is None for event in events)
    assert all(store.member(event["pubkey"]) for event in events)
