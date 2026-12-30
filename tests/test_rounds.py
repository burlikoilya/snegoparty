"""Local regression tests for the game engine. No network or audio devices."""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import rounds
import server


class RoundsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name)
        self.clock = 10_000_000
        env = patch.multiple(server, DATA=path, DB=path/"db", now=lambda: self.clock)
        env.start()
        self.addCleanup(env.stop)
        server.init_db()
        self.rev = 0
        self.op("add", names=["Аня", "Андрей", "Рома", "Лёша", "Ира", "Оля", "Миша"])
        self.ids = [p["id"] for p in self.s["players"]]

    def op(self, op, **args):
        data = {"op":op, "rev":self.rev, **args}
        if op not in ("start", "add"):
            data["game"] = self.s["active"]
        self.s = server.access(data, True)["state"]
        self.rev = self.s["rev"]
        return self.s.get("round")

    def move(self, action, **args):
        return self.op("round", key=self.s["round"]["key"], action=action, **args)

    def start(self, gid):
        return self.op("start", game=gid)

    def begin(self):
        return self.op("timer", action="run")

    def guest(self):
        s = server.access()["state"]
        self.assertNotIn("_play", s)
        self.assertFalse(s["history"])
        return s["round"]

    def test_all_games(self):
        for gid in range(1,46):
            with self.subTest(gid=gid):
                ready = self.start(gid)
                self.assertEqual(ready["phase"], "ready")
                self.assertNotIn("prompt", self.guest())
                if gid==11:
                    self.move("dare")
                if gid==36:
                    self.move("cell", value=5)
                live = self.begin()
                self.assertTrue(live["prompt"])
                self.assertEqual(live["phase"], "playing")
                for private in ("price", "answer", "clues", "secret", "missions", "track", "variants", "author"):
                    self.assertNotIn(private, self.guest())
                if gid in rounds.MUSIC:
                    path = "/"+live["track"]+".mp3"
                    audio, mime = server.FILES[path]
                    self.assertEqual(mime, "audio/mpeg")
                    self.assertGreater(len(audio), 30000)
                self.clock += 1200
                self.op("timer", action="pause")
                paused = self.guest()
                self.clock += 9000000
                self.assertEqual(self.guest(), paused)
                self.begin()
                if gid==1:
                    for _ in range(len(self.ids)-2):
                        self.move("handoff")
                self.clock += 3600001
                done = self.guest()
                self.assertEqual(done["phase"], "done")
                if gid in {1,3,5,8,9,12,18,19,20,21,22,23,35,36,37,39,40,43,44}:
                    self.assertTrue(done["answer"])
                self.assertEqual(self.move("next")["number"],2)
                self.op("finish")
                self.assertNotIn("round", self.s)
        self.assertEqual(len(self.s["played"]),45)

    def test_emoji_deck_and_hint(self):
        self.start(22)
        seen = set()
        for _ in range(24):
            r = self.begin()
            self.assertNotIn(r["prompt"], seen)
            seen.add(r["prompt"])
            self.assertNotIn("options", r)
            self.move("hint")
            self.assertEqual(self.guest()["value"], 1)
            self.clock += 20000
            done = self.guest()
            self.assertIn(done["answer"], done["options"])
            self.move("next")

    def test_typed_guess(self):
        self.start(22)
        question = self.begin()["prompt"]
        answer = next(x[1] for x in rounds.d.SONGS if x[0]==question)
        self.move("guess", value="Ответ совсем другой")
        self.assertNotIn("answer",self.guest())
        self.move("guess", value=answer.upper().replace("Ё","Е")+"!")
        self.assertTrue(self.guest()["matched"])
        self.assertEqual(self.guest()["answer"],answer)

    def test_scores_and_double_click(self):
        self.start(26)
        self.begin()
        self.move("mark", value=6)
        self.move("award", player=self.ids[0])
        self.assertEqual(self.s["players"][0]["score"],7)
        with self.assertRaises(server.BadRequest):
            self.move("award", player=self.ids[0])
        self.op("undo", entry=self.s["history"][0]["id"])
        self.assertEqual(self.s["players"][0]["score"],0)
        self.move("next")
        self.begin()
        self.move("mark",value=5)
        with self.assertRaises(server.BadRequest):
            self.move("mark",value=2)
        self.move("mark",value=1)
        self.move("award",player=self.ids[1])
        self.assertEqual(self.s["players"][1]["score"],6)

    def test_secret_circle(self):
        for gid in (14,45):
            tasks = self.start(gid)["missions"]
            self.assertEqual(len(tasks),7)
            self.assertTrue(all(x["who"]!=x["target"] for x in tasks))
            self.assertEqual({x["who"] for x in tasks},{x["target"] for x in tasks})
            self.begin()
            self.assertNotIn("missions", self.guest())
            self.move("show")
            self.assertEqual(self.guest()["missions"],tasks)
            self.op("finish")

    def test_custom_quiz_and_stale_round(self):
        old = self.start(12)
        self.move("custom",value=["Снег", "Сани", "Груша"])
        r=self.begin()
        self.move("pick",value=r["options"].index("Груша"))
        self.assertEqual(self.guest()["answer"], "Груша")
        self.move("next")
        with self.assertRaises(server.BadRequest):
            self.op("round", action="show", key=old["key"])

    def test_board(self):
        self.start(36)
        for i in range(9):
            r=self.move("cell",value=i)
            self.assertEqual(len(r["used"]),i+1)
            self.assertEqual(r["value"],1+i%3)
            self.begin()
            self.move("show")
            r=self.move("next")
            if i<8:
                with self.assertRaises(server.BadRequest):
                    self.move("cell",value=i)
        self.assertFalse(r["used"])

    def test_price_and_auction(self):
        self.start(37)
        self.move("custom",value=99,label="Леденец")
        self.begin()
        for i,price in enumerate([98,100,111]):
            self.move("mark",value=price,player=self.ids[i])
        self.assertEqual(self.guest()["marks"],3)
        self.move("show")
        self.move("award")
        self.assertEqual([p["score"] for p in self.s["players"][:3]],[1,1,0])
        self.op("finish")
        self.start(42)
        self.begin()
        self.move("mark",value=1,player=self.ids[0])
        with self.assertRaises(server.BadRequest):
            self.move("mark",value=2,player=self.ids[1])
        self.move("show")
        self.move("award")
        self.assertEqual(self.s["players"][0]["score"],0)

    def test_portrait_and_clues(self):
        self.start(5)
        self.begin()
        self.move("ink",value=[-1,132,46320])
        self.assertEqual(self.guest()["ink"],[-1,132,46320])
        self.op("finish")
        self.start(44)
        self.begin()
        for i in range(3):
            self.move("hint")
            self.assertEqual(len(self.guest()["opened"]),i+1)
        self.assertFalse(self.guest()["canHint"])

    def test_music_order(self):
        self.start(23)
        tracks=set()
        for _ in range(7):
            track=self.begin()["track"]
            self.assertNotIn(track,tracks)
            tracks.add(track)
            self.move("next")
        self.move("custom",value="Мой файл")
        live=self.begin()
        self.assertNotIn("track",live)
        self.assertNotIn("options",live)
        self.assertNotIn("Мой файл",str(self.guest()))
        self.move("show")
        self.assertEqual(self.guest()["answer"],"Мой файл")

    def test_stopwatch(self):
        self.start(27)
        for elapsed in [2000,1100,1100,2200]:
            self.begin()
            self.clock+=elapsed
            self.move("finishTime")
            self.move("next")
        self.begin()
        self.move("show")
        self.move("award",value="podium")
        self.assertEqual(sorted(p["score"] for p in self.s["players"]),[0,0,0,1,2,3,3])

    def test_upgrade_old_active(self):
        legacy=dict(self.s,active=22,timer=dict(end=self.clock+20000,duration=20,left=20000))
        with sqlite3.connect(server.DB) as db:
            db.execute("UPDATE party SET body=?",(json.dumps(legacy),))
        a=self.guest()
        server.init_db()
        self.assertEqual(a,self.guest())
        self.assertEqual(a["phase"],"playing")
        self.assertEqual(len(server.access()["state"]["players"]),7)
