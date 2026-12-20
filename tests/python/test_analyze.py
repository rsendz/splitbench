import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
import analyze  # noqa: E402


def trial(**changes):
    return {
        "trial": 1, "status": "success", "score": 8, "cost_usd": 0.2, "estimated": False,
        "latency_seconds": 60, "total_tokens": 1000, "input_tokens": 900, "cache_read_tokens": 0,
        "cache_write_tokens": 0, "output_tokens": 100, "turns": 5, "subagents": 0,
        "rubric_scores": {"works": 3}, **changes,
    }


def result(run_id, trials, **changes):
    return {
        "format": 1, "run_id": run_id, "timestamp": "2027-01-02T14:30:22Z", "task": "demo",
        "model": "sonnet", "effort": "high", "parallel": True, "judged": False,
        "results": {name: {"trials": rows} for name, rows in trials.items()}, **changes,
    }


class AnalyzeTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.dir = Path(directory.name)

    def save(self, *results):
        for value in results:
            file = self.dir / value["run_id"] / "result.json"
            file.parent.mkdir()
            file.write_text(json.dumps(value))

    def run_command(self, *argv):
        args = analyze.build_parser().parse_args([argv[0], str(self.dir), *argv[1:]])
        return args.run(args)

    def test_pools_trials_of_comparable_runs(self):
        self.save(
            result("a", {"single": [trial(score=8)]}),
            result("b", {"single": [trial(score=10)]}),
            result("c", {"single": [trial(score=1)]}, model="haiku"),
        )
        pooled, other = json.loads(self.run_command("summary", "--format", "json"))
        self.assertEqual((pooled["trials"], pooled["score"]), (2, 9))
        self.assertAlmostEqual(pooled["score_stdev"], 1.414, places=3)
        self.assertEqual((other["model"], other["score"]), ("haiku", 1))

    def test_keeps_runs_with_a_pipeline_retry_apart(self):
        self.save(
            result("a", {"pipeline": [trial()]}),
            result("b", {"pipeline": [trial()]}, pipeline_retry=False),
            result("c", {"pipeline": [trial()]}, pipeline_retry=True),
        )
        summaries = json.loads(self.run_command("summary", "--format", "json"))
        self.assertEqual([(s["pipeline_retry"], s["trials"]) for s in summaries], [(False, 2), (True, 1)])
        self.assertIn("with pipeline retry", self.run_command("summary"))

    def test_leaves_failed_trials_out_of_the_means(self):
        self.save(result("a", {"single": [trial(), trial(status="timeout", score=0)], "fan_out": [trial(status="error")]}))
        table = self.run_command("summary")
        self.assertRegex(table, r"Single Agent\s+1/2\s+8\.0")
        self.assertRegex(table, r"Fan-Out\s+0/1\s+-")

    def test_bars_are_scaled_and_sorted(self):
        self.save(result("a", {"single": [trial(cost_usd=0.4)], "pipeline": [trial(cost_usd=0.1)]}))
        chart = self.run_command("compare", "--width", "20")
        cost = chart.split("Cost\n")[1].split("\n\n")[0].splitlines()
        self.assertEqual([line.count("█") for line in cost], [5, 20])
        self.assertIn("Pipeline", cost[0])

    def test_exports_one_row_per_trial(self):
        self.save(result("a", {"single": [trial(), trial(trial=2)]}))
        output = self.dir / "out.csv"
        self.run_command("export", "--output", str(output))
        with open(output, newline="") as file:
            rows = list(csv.DictReader(file))
        self.assertEqual([row["trial"] for row in rows], ["1", "2"])
        self.assertEqual(rows[0]["rubric_works"], "3")

    def test_refuses_other_files(self):
        (self.dir / "result.json").write_text("{}")
        with self.assertRaises(SystemExit):
            self.run_command("summary")


if __name__ == "__main__":
    unittest.main()
