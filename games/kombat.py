"""Thunder Dojo: real-time arcade fighting with seven fighters and six arenas.

Same shape as Heaven Brawl. The room record only holds the slow stuff: who picked which
fighter, which arena the match is in and the final result. The fight itself runs in the
browsers and travels as small, frequent updates (see realtime.py), carried only by shadeDB.
"""
import random
import secrets

TITLE = "Thunder Dojo"
BLURB = "Real-time martial arts for two. Seven fighters, six arenas, combos, supers and a finishing move."
ROUNDS_TO_WIN = 2
CLASSES = {
    "raijin": dict(title="Raijin", special="Chain Lightning", hp=100, spd=4, pow=3,
                   blurb="Thunder sage. Fast bolts that cross the arena."),
    "ember": dict(title="Ember", special="Dragon Fire", hp=105, spd=3, pow=4,
                  blurb="Fire monk. A slow, heavy fireball."),
    "jade": dict(title="Jade", special="Spirit Wave", hp=95, spd=4, pow=3,
                 blurb="Shadow ninja. Balanced, with a long trailing scarf."),
    "frost": dict(title="Frost", special="Ice Spear", hp=110, spd=3, pow=3,
                  blurb="Armoured ice warrior. Spears slow whoever they hit."),
    "viper": dict(title="Viper", special="Fang Rush", hp=90, spd=5, pow=3,
                  blurb="Masked assassin. Fastest on foot, lunges with her blades."),
    "shade": dict(title="Shade", special="Smoke Bomb", hp=100, spd=4, pow=3,
                  blurb="Shadow stalker. Smoke that blinds, and a shadow form nothing can touch."),
    "titan": dict(title="Titan", special="Quake", hp=135, spd=2, pow=5,
                  blurb="A wall of muscle. Sends a shockwave along the ground."),
}
ARENAS = {
    "temple": "Temple Courtyard", "lava": "Lava Bridge", "peak": "Frozen Peak",
    "city": "Neon Rooftop", "bamboo": "Bamboo Grove", "ruins": "Desert Ruins",
}


def new_state(first="p1"):
    return dict(phase="pick", picks={"p1": None, "p2": None}, gen=secrets.randbits(31),
                arena=random.choice(list(ARENAS)), wins={"p1": 0, "p2": 0}, turn=None)


def can_act(state, slot):
    """Picking happens once each. The fight is real time, so both players are always 'on'."""
    return state["picks"][slot] is None if state["phase"] == "pick" else True


def apply(state, slot, move, names):
    """Returns (error, log_lines, end). Never mutates state when it returns an error."""
    if state["phase"] == "pick":
        cls = move.get("pick")
        if cls not in CLASSES:
            return "Choose a fighter.", [], None
        if state["picks"][slot]:
            return "You already chose a fighter.", [], None
        state["picks"][slot] = cls
        if all(state["picks"].values()):
            state["phase"] = "fight"
            p = state["picks"]
            return None, [f"{names['p1']} the {CLASSES[p['p1']]['title']} faces "
                          f"{names['p2']} the {CLASSES[p['p2']]['title']} in the {ARENAS[state['arena']]}."], None
        return None, [], None
    fin = move.get("finish")  # the host reports the final result when the match is decided
    if not isinstance(fin, dict):
        return "The fight is played live in the arena.", [], None
    if slot != "p1":
        return "Only the host reports the result.", [], None
    winner = fin.get("winner")
    if winner not in ("p1", "p2", "draw"):
        return "Unknown result.", [], None
    wins = fin.get("wins") if isinstance(fin.get("wins"), dict) else {}
    state["wins"] = {s: max(0, min(ROUNDS_TO_WIN, int(wins.get(s, 0) or 0))) for s in ("p1", "p2")}
    w = state["wins"]
    if winner == "draw":
        return None, [], dict(winner=winner, text="Draw")
    how = "Fatality" if fin.get("fatality") else "Best of three"
    return None, [], dict(winner=winner, text=f"{how}, {w['p1']} to {w['p2']}")


def bot_move(state, slot):
    """The computer opponent plays in the browser, not here. It only picks a fighter."""
    return {"pick": random.choice(list(CLASSES))} if state["phase"] == "pick" else None


def view_state(state, viewer):
    op = "p2" if viewer == "p1" else "p1"
    fighting = state["phase"] == "fight"
    return dict(phase=state["phase"], turn=None, gen=state["gen"], wins=state["wins"], rounds=ROUNDS_TO_WIN,
                arena=state["arena"], my_pick=state["picks"][viewer], opp_picked=state["picks"][op] is not None,
                me=state["picks"][viewer] if fighting else None, opp=state["picks"][op] if fighting else None)
