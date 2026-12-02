"""Build da variante elderBear sobre a fonte segmentada compartilhada dos ursos."""
import os
import runpy

os.environ["MONSTER_VARIANT"] = "elderBear"
runpy.run_path(
    os.path.join(os.environ["REPO"], "art-source", "monsters", "caveBear", "build.py"),
    run_name="__main__",
)
