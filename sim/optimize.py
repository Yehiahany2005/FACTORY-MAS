"""Runs the optimizer from anywhere: python sim/optimize.py <model.py> <params.json> <study.json> [options].

The same as `python -m twinsim.optimize` from inside sim/ (see twinsim/optimize.py).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from twinsim.optimize import main  # noqa: E402

if __name__ == '__main__':
    sys.exit(main())
