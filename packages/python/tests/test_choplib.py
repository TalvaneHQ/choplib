import choplib


def test_prefix_search_finds_amala_first():
    assert choplib.search("ama")[0].slug == "amala"


def test_search_ignores_case_and_accents():
    assert choplib.search("ÀMÀLÀ")[0].slug == "amala"


def test_alias_search():
    assert choplib.search("koose")[0].slug == "akara"
    assert choplib.search("sobolo")[0].slug == "zobo"


def test_multi_word_prefix():
    assert choplib.search("pou ya")[0].slug == "pounded-yam"


def test_filters():
    results = choplib.search("soup", limit=50, country="gh")
    assert results and all("GH" in f.eaten_in for f in results)
    assert all(f.category == "swallow" for f in choplib.search("a", limit=50, category="swallow"))


def test_get_and_missing():
    assert choplib.get("waakye").name == "Waakye"
    assert choplib.get("does-not-exist") is None


def test_empty_query_and_limit():
    assert choplib.search("   ") == []
    assert len(choplib.search("a", limit=3)) == 3
    assert choplib.search("a", limit=-1) == []


def test_served_with_points_to_real_dishes():
    for food in choplib.all_foods():
        for other in food.served_with:
            assert choplib.get(other) is not None
