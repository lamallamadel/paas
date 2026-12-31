#!/usr/bin/env python3
"""Compare a restored cluster with the real one, from two "kubectl get -o json". Never prints a value.

An object changed since the snapshot has another resourceVersion: it is only listed. With the same
resourceVersion, its content must be the same: this proves that the secrets were really decrypted.
"""
import collections
import json
import sys


def load(path):
    with open(path, encoding="utf-8") as stream:
        return {(i["kind"], i["metadata"].get("namespace", ""), i["metadata"]["name"]): i for i in json.load(stream)["items"]}


def show(title, keys):
    if keys:
        print(f"{title}: {len(keys)}")
        for kind, namespace, name in sorted(keys)[:15]:
            print(f"  {kind} {namespace}/{name}")


def main():
    restored = load(sys.argv[1])
    counts = collections.Counter(kind for kind, _, _ in restored)
    print(", ".join(f"{kind}: {count}" for kind, count in sorted(counts.items())))
    if not counts["Deployment"] or not counts["Secret"]:
        sys.exit("ERROR: the restored cluster has no application or no secret")
    if len(sys.argv) < 3:
        return
    real = load(sys.argv[2])
    version = lambda i: i["metadata"]["resourceVersion"]
    content = lambda i: {k: v for k, v in i.items() if k not in ("metadata", "status")}
    same = [key for key in restored.keys() & real.keys() if version(restored[key]) == version(real[key])]
    wrong = [key for key in same if content(restored[key]) != content(real[key])]
    print(f"identical: {len(same) - len(wrong)}, of which {sum(key[0] == 'Secret' for key in same)} secrets")
    show("changed since the snapshot", [key for key in restored.keys() & real.keys() if version(restored[key]) != version(real[key])])
    show("created since the snapshot", real.keys() - restored.keys())
    show("deleted since the snapshot", restored.keys() - real.keys())
    if wrong or not same:
        show("DIFFERENT CONTENT", wrong)
        sys.exit("ERROR: the restored objects are not the saved ones")


if __name__ == "__main__":
    main()
