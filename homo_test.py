import random

def run_homogenous(strat_func, num_rounds=1000000):
    total_profit = 0.0
    for _ in range(num_rounds):
        signals = [random.randint(1, 100) for _ in range(10)]
        bids = [strat_func(s) for s in signals]
        max_b = max(bids)
        winners = [i for i, b in enumerate(bids) if b == max_b]
        winner = random.choice(winners)
        V = max(signals)
        if winner == 0:
            total_profit += (V - bids[winner])
    return total_profit / num_rounds

for c in [0.60, 0.65, 0.68, 0.70, 0.72, 0.75, 0.78, 0.80, 0.82, 0.85]:
    prof = run_homogenous(lambda x: int(x * c), 1000000)
    print(f"c={c}: profit per auction vs self = {prof:.4f}")
