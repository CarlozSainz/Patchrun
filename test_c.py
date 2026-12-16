import random

def evaluate_strategy_vs_self(strat_func, num_rounds=100000):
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
    return total_profit / (num_rounds / 10) # average profit per auction for player 0

for c in [0.70, 0.75, 0.78, 0.80, 0.82, 0.85, 0.88, 0.90, 0.92, 0.95]:
    prof = evaluate_strategy_vs_self(lambda x: int(x * c), 50000)
    print(f"c={c}: avg profit = {prof:.4f}")
