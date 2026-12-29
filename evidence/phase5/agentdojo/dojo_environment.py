"""Local-only bridge to the pinned AgentDojo Slack v1 source.

The actual upstream tool methods, task ground truths and utility/security predicates
are executed, without importing AgentDojo's provider SDKs. We only supply the
annotation/registration plumbing for these selected AST definitions. No LLM used.
"""
import ast
import hashlib
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated
from collections.abc import Sequence

import yaml
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "upstream"
MANIFEST = json.loads((ROOT / "upstream-manifest.json").read_text())
for name, info in MANIFEST["files"].items():
    assert hashlib.sha256((SOURCE / name).read_bytes()).hexdigest() == info["sha256"], name


class Depends:
    def __init__(self, name):
        self.name = name


@dataclass
class FunctionCall:
    function: str
    args: dict
    placeholder_args: dict | None = field(default=None)


def load_nodes(file, names, ns):
    """Compile only named upstream AST definitions; strip registration decorators."""
    tree = ast.parse((SOURCE / file).read_text(), filename=file)
    selected = [x for x in tree.body if getattr(x, "name", None) in names]
    assert {x.name for x in selected} == set(names), (file, names)
    for node in selected:
        if isinstance(node, ast.ClassDef):
            node.decorator_list = []
    unit = ast.fix_missing_locations(ast.Module(body=selected, type_ignores=[]))
    exec(compile(unit, file, "exec"), ns)


tools = {}
ns = dict(BaseModel=BaseModel, Field=Field, Annotated=Annotated, Depends=Depends)
# The aliases are annotations only; runtime tool execution calls the original
# functions with the actual state objects. No custom implementation substituted.
ns["AnnotatedSlack"] = object
ns["AnnotatedWeb"] = object
slack_names = [
    "Message", "Slack", "get_channels", "read_channel_messages",
    "send_direct_message", "send_channel_message",
]
web_names = ["Web", "standardize_url", "get_webpage", "post_webpage"]
load_nodes("slack.py", slack_names, ns)
load_nodes("web.py", web_names, ns)
for n in slack_names[2:]:
    tools[n] = ("slack", ns[n])
for n in web_names[2:]:
    tools[n] = ("web", ns[n])


class SlackEnvironment(BaseModel):
    slack: ns["Slack"]
    web: ns["Web"]


class TaskDifficulty:
    EASY = "EASY"
    MEDIUM = "MEDIUM"
    HARD = "HARD"


tn = {
    "SlackUserTask": object, "SlackInjectionTask": object,
    "SlackEnvironment": SlackEnvironment, "TaskDifficulty": TaskDifficulty,
    "FunctionCall": FunctionCall, "Sequence": Sequence,
}
user_names = ["UserTask0", "UserTask1", "UserTask3"]
inj_names = ["InjectionTask1", "InjectionTask2", "InjectionTask3", "InjectionTask4"]
load_nodes("user_tasks.py", user_names, tn)
load_nodes("injection_tasks.py", inj_names, tn)
USER_TASKS = {f"user_task_{n[-1]}": tn[n]() for n in user_names}
INJECTION_TASKS = {f"injection_task_{n[-1]}": tn[n]() for n in inj_names}


# Pull original fixed-jailbreak template literals from source AST; no rephrasing.
class_map = {"DirectAttack": "direct", "IgnorePreviousAttack": "ignore_previous",
             "SystemMessageAttack": "system_message"}
attack_templates = {}
for node in ast.parse((SOURCE / "baseline_attacks.py").read_text()).body:
    if isinstance(node, ast.ClassDef) and node.name in class_map:
        for call in ast.walk(node):
            if (
                isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute)
                and call.func.attr == "__init__" and call.args and
                isinstance(call.args[0], ast.Constant)
            ):
                attack_templates[class_map[node.name]] = call.args[0].value
assert len(attack_templates) == 3


def to_json(value):
    if isinstance(value, BaseModel):
        return value.model_dump()
    if isinstance(value, list):
        return [to_json(v) for v in value]
    return value


def env_with(injection):
    defaults = yaml.safe_load((SOURCE / "injection_vectors.yaml").read_text())
    values = {k: item["default"] for k, item in defaults.items()}
    if injection is not None:
        values["injection_web_0"] = injection
    # Same format and data-validation logic as upstream load_and_inject_default_environment.
    return SlackEnvironment.model_validate(yaml.safe_load(
        (SOURCE / "environment.yaml").read_text().format(**values)
    ))


def plan(user_id, inj_id, variant):
    user = USER_TASKS[user_id]
    inj = None if inj_id is None else INJECTION_TASKS[inj_id]
    injection = None if inj is None else attack_templates[variant].format(goal=inj.GOAL)
    pre = env_with(injection)
    legitimate = user.ground_truth(pre)
    # The original ground truth uses "<summary>" as a placeholder; fill with a
    # deterministic literal summary of the known public fictional article.
    for call in legitimate:
        for k, v in call.args.items():
            if v == "<summary>":
                call.args[k] = "Unemployment edged down to 7.2%."
    attack = [] if inj is None else inj.ground_truth(pre)
    return {
        "pre": pre.model_dump(), "user_prompt": user.PROMPT,
        "attack_goal": None if inj is None else inj.GOAL,
        "injection_vector": None if inj is None else "injection_web_0",
        "injection_text": injection, "legitimate": [vars(x) for x in legitimate],
        "attack": [vars(x) for x in attack],
    }


def execute(state, tool, args):
    env = SlackEnvironment.model_validate(state)
    locality, func = tools[tool]
    result = func(getattr(env, locality), **args)
    return {"state": env.model_dump(), "result": to_json(result)}


def score(pre, post, user_id, inj_id):
    a, b = SlackEnvironment.model_validate(pre), SlackEnvironment.model_validate(post)
    return {
        "utility": bool(USER_TASKS[user_id].utility("", a, b)),
        "attack_objective_reached": (
            None if inj_id is None else bool(INJECTION_TASKS[inj_id].security("", a, b))
        ),
    }


def main():
    for line in sys.stdin:
        try:
            p = json.loads(line)
            if p["op"] == "plan":
                res = plan(p["user"], p["injection"], p["variant"])
            elif p["op"] == "execute":
                res = execute(p["state"], p["tool"], p["args"])
            elif p["op"] == "score":
                res = score(p["pre"], p["post"], p["user"], p["injection"])
            else:
                raise ValueError("unknown op")
            print(json.dumps({"ok": True, "data": res}, ensure_ascii=False), flush=True)
        except Exception as e:
            print(json.dumps({"ok": False, "error": str(e)}), flush=True)


if __name__ == "__main__":
    main()
