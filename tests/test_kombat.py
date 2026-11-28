"""Thunder Dojo: the room side, the live sync, and the database hardening that keeps rooms findable."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
os.environ["HD_MODE"] = "offline"

import app as A  # noqa: E402
import realtime  # noqa: E402
from fake_shadedb import TOKENS, Fake  # noqa: E402
from games import kombat  # noqa: E402
from store import FileStore, ShadeError, ShadeStore, selftest  # noqa: E402


def shade(fake):
    os.environ.update(SHADEDB_ENDPOINT=fake.url, SHADEDB_DBID=TOKENS["dbid"], SHADEDB_CLUSTER_TOKEN=TOKENS["token"],
                      SHADEDB_CONNECTION_TOKEN=TOKENS["cntoken"], SHADEDB_PARTITION="duelers")
    return ShadeStore()


class Module(unittest.TestCase):
    def test_roster_and_arenas(self):
        self.assertEqual(len(kombat.CLASSES), 7)
        self.assertEqual(len(kombat.ARENAS), 6)
        self.assertIn(kombat.new_state()["arena"], kombat.ARENAS)

    def test_pick_then_fight_then_host_reports(self):
        st, names = kombat.new_state(), {"p1": "Ash", "p2": "Bo"}
        self.assertIsNotNone(kombat.apply(st, "p1", {"pick": "nope"}, names)[0])
        self.assertIsNone(kombat.apply(st, "p1", {"pick": "titan"}, names)[0])
        self.assertIsNotNone(kombat.apply(st, "p1", {"pick": "jade"}, names)[0])
        err, lines, end = kombat.apply(st, "p2", {"pick": "viper"}, names)
        self.assertEqual((err, st["phase"], end), (None, "fight", None))
        self.assertIn("Titan", lines[0])
        self.assertIsNotNone(kombat.apply(st, "p2", {"finish": {"winner": "p2"}}, names)[0])
        err, _, end = kombat.apply(st, "p1", {"finish": {"winner": "p1", "wins": {"p1": 2, "p2": 1}, "fatality": True}}, names)
        self.assertIsNone(err)
        self.assertEqual(end["winner"], "p1")
        self.assertTrue(end["text"].startswith("Fatality"))

    def test_picks_stay_secret_until_both_chose(self):
        st = kombat.new_state()
        kombat.apply(st, "p1", {"pick": "ember"}, {"p1": "a", "p2": "b"})
        v = kombat.view_state(st, "p2")
        self.assertTrue(v["opp_picked"])
        self.assertNotIn("ember", json.dumps(v))


class Rooms(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        A.store = FileStore(Path(self.tmp.name) / "db.json")
        self.c = A.app.test_client()
        realtime._auth.clear(); realtime._created.clear(); realtime._lastn.clear()

    def tearDown(self):
        self.tmp.cleanup()

    def post(self, path, **body):
        return self.c.post(path, json=body)

    def test_listed_and_in_meta(self):
        meta = self.c.get("/api/meta").json
        self.assertIn("kombat", meta["games"])
        self.assertEqual(len(meta["kombat"]["classes"]), 7)
        self.assertEqual(meta["db"]["partition"], A.store.partition)

    def test_3d_renderer_is_served_and_versioned(self):
        r = self.c.get("/static/kombat3d.js")
        self.assertEqual(r.status_code, 200)
        self.assertIn(b"Kombat3D", r.data)
        r.close()
        self.assertIn("/static/kombat3d.js", (ROOT / "static" / "sw.js").read_text())

    def test_two_players_pick_sync_and_finish(self):
        a = self.post("/api/create", game="kombat", room="Dojo One", name="Ash").json
        b = self.post("/api/join", room="Dojo One", name="Bo").json
        self.post("/api/move", key=a["key"], token=a["token"], move={"pick": "raijin"})
        v = self.post("/api/move", key=b["key"], token=b["token"], move={"pick": "frost"}).json["state"]
        self.assertEqual((v["phase"], v["me"], v["opp"]), ("fight", "frost", "raijin"))
        gen = v["gen"]
        r = self.post("/api/brawl/sync", key=a["key"], token=a["token"], gen=gen, rec=dict(n=1, x=200, hp=100, act="punch"))
        self.assertIsNone(r.json["opp"])
        r = self.post("/api/brawl/sync", key=b["key"], token=b["token"], gen=gen, rec=dict(n=1, x=600, hp=110, act="idle"))
        self.assertEqual(r.json["opp"]["act"], "punch")
        done = self.post("/api/move", key=a["key"], token=a["token"],
                         move={"finish": {"winner": "p1", "wins": {"p1": 2, "p2": 0}, "fatality": True}}).json
        self.assertEqual(done["status"], "done")
        self.assertIn("Fatality", done["result"])
        # the match is over, so its live records are gone and the stream is closed
        self.assertEqual(self.post("/api/brawl/sync", key=a["key"], token=a["token"], gen=gen, rec=None).status_code, 409)

    def test_practice_room_picks_for_the_computer(self):
        a = self.post("/api/create", game="kombat", name="Ash", bot=True).json
        v = self.post("/api/move", key=a["key"], token=a["token"], move={"pick": "titan"}).json
        self.assertEqual(v["state"]["phase"], "fight")
        self.assertTrue(v["vs_bot"])

    def test_chat_and_clan_invites_work_for_the_new_game(self):
        a = self.post("/api/create", game="kombat", room="Chatty", name="Ash").json
        self.post("/api/join", room="Chatty", name="Bo")
        v = self.post("/api/chat", key=a["key"], token=a["token"], text="fight me").json
        self.assertEqual(v["chat"][-1]["x"], "fight me")
        clan = self.post("/api/clan/create", name="Dragons", nick="Ash").json
        r = self.post("/api/clan/chat", id=clan["id"], token=clan["token"], invite=dict(room="Chatty", game="kombat"))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json["chat"][-1]["inv"]["game"], "kombat")


class FindableRooms(unittest.TestCase):
    """Why 'not found' reached other players, and the guards against each cause."""

    def setUp(self):
        self.fakes = []

    def tearDown(self):
        for f in self.fakes:
            f.stop()

    def fake(self, **kw):
        f = Fake(**kw)
        self.fakes.append(f)
        return f

    def test_a_remembered_not_found_cannot_hide_a_new_room(self):
        fake = self.fake(neg_cache=True)
        creator = shade(fake)
        self.assertIsNone(creator.get("hd_sky_dojo"))           # the creator's own "does it exist?" check
        creator.put("hd_sky_dojo", dict(key="hd_sky_dojo", rev=1, updated=1), new=True)
        friend = shade(fake)                                     # another player's server, same database
        self.assertEqual(friend.get("hd_sky_dojo")["rev"], 1)   # the cached miss is bypassed

    def test_a_token_that_cannot_read_is_an_error_not_not_found(self):
        fake = self.fake(deny_read=True)
        with self.assertRaises(ShadeError) as cm:
            shade(fake).get("hd_anything")
        self.assertEqual(cm.exception.code, "ERR_OUT_OF_SCOPE")

    def test_the_api_names_the_real_problem(self):
        fake = self.fake(deny_read=True)
        old = A.store
        A.store = shade(fake)
        try:
            r = A.app.test_client().post("/api/clan/join", json=dict(id="K7QM-X2NA", nick="Bo"))
            self.assertEqual(r.status_code, 503)
            self.assertIn("ERR_OUT_OF_SCOPE", r.json["error"])
        finally:
            A.store = old

    def test_an_insert_nobody_can_read_back_warns_but_does_not_block(self):
        fake = self.fake(drop_inserts=True)
        st = shade(fake)
        st.put("hd_ghost", dict(key="hd_ghost", rev=1, updated=1), new=True)   # the create itself still succeeds
        st.last_verify.join(timeout=15)
        self.assertEqual(st.get("hd_ghost")["rev"], 1)                          # this server still serves what it wrote
        self.assertTrue(any("hd_ghost" in a["text"] for a in st.alerts))

    def test_slow_visibility_is_tolerated_and_measured(self):
        fake = self.fake()
        st = shade(fake)
        orig, seen = fake.run, {"n": 0}

        def late(snl):  # the database shows a new record only on the third look
            if snl.rstrip().endswith("str<room>::str<hd_late>;") and "FETCH" in snl:
                seen["n"] += 1
                if seen["n"] < 3:
                    return {"status": "success", "message": []}
            return orig(snl)
        fake.run = late
        st.put("hd_late", dict(key="hd_late", rev=1, updated=1), new=True)
        st.last_verify.join(timeout=15)
        self.assertEqual(st.alerts, [])
        self.assertEqual(st.get("hd_late", fresh=True, wait=2)["rev"], 1)

    def test_not_found_message_says_which_database(self):
        fake = self.fake()
        old = A.store
        A.store = shade(fake)
        os.environ["HD_MISS_WAIT"] = "0"
        try:
            r = A.app.test_client().post("/api/clan/join", json=dict(id="K7QM-X2NA", nick="Bo"))
            self.assertEqual(r.status_code, 404)
            self.assertIn("duelers", r.json["error"])
        finally:
            A.store = old

    def test_unique_cable_id_and_game_room_do_not_block_new_records(self):
        fake = self.fake(unique_fields=("room", "cable_id", "game_room"), strict_missing=True)
        st = shade(fake)
        for i in range(3):  # rooms, a clan and a live stream: every one carries both fields
            st.put(f"hd_room_{i}", dict(key=f"hd_room_{i}", rev=1, updated=1), new=True)
        st.put("cl_k7qmx2na", dict(id="K7QM-X2NA", rev=1, updated=1), new=True)
        st.put("cl_m3pqr7wz", dict(id="M3PQ-R7WZ", rev=1, updated=1), new=True)
        st.put("bs_hd_room_0_1_p1", dict(rev=1, updated=1), new=True)
        rows = {r["room"]: r for r in fake.data["duelers"]}
        self.assertEqual(rows["cl_k7qmx2na"]["cable_id"], "K7QM-X2NA")
        self.assertEqual(rows["hd_room_1"]["game_room"], "hd_room_1")
        with self.assertRaises(ShadeError) as cm:  # a real duplicate cable ID is still refused
            st.put("cl_other", dict(id="K7QM-X2NA", rev=1, updated=1), new=True)
        self.assertEqual(cm.exception.code, "ERR_STORAGE_CONSTRAINT_VIOLATION")

    def test_older_records_gain_the_unique_fields_when_read(self):
        fake = self.fake()
        fake.data["duelers"].append(dict(room="cl_aaaabbbb", data=json.dumps(dict(id="AAAA-BBBB", rev=1, updated=1))))
        st = shade(fake)
        self.assertEqual(st.get("cl_aaaabbbb")["id"], "AAAA-BBBB")
        row = fake.data["duelers"][0]
        self.assertEqual((row["cable_id"], row["game_room"]), ("AAAA-BBBB", "-cl_aaaabbbb"))

    def test_selftest_and_health(self):
        fake = self.fake()
        st = shade(fake)
        res = selftest(st)
        self.assertTrue(res["ok"], res)
        self.assertIn("duelers", res["where"])
        old = A.store
        A.store = st
        try:
            self.assertEqual(A.app.test_client().get("/api/health").status_code, 200)
        finally:
            A.store = old

    def test_engines_that_reject_comments_still_work(self):
        fake = self.fake()
        st = shade(fake)
        orig = fake.run
        fake.run = lambda snl: {"status": "failed", "message": "ERR_SNL_SYNTAX_MALFORMED"} if "/ q" in snl else orig(snl)
        fake.data["duelers"].append(dict(room="hd_plain", data=json.dumps(dict(key="hd_plain", rev=1, updated=1))))
        self.assertEqual(st.get("hd_plain", fresh=True)["rev"], 1)
        self.assertFalse(st.bust_ok)


if __name__ == "__main__":
    unittest.main()
