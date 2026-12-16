import random

def evaluate_best2(my_strat, num_rounds=1000000):
    total_profit = 0.0
    for _ in range(num_rounds):
        opp_cs = [random.uniform(0.75, 0.92) for _ in range(9)]
        signals = [random.randint(1, 100) for _ in range(10)]

        my_bid = my_strat(signals[0])
        opp_bids = [int(signals[i] * opp_cs[i-1]) for i in range(1, 10)]

        bids = [my_bid] + opp_bids
        max_b = max(bids)
        winners = [i for i, b in enumerate(bids) if b == max_b]
        winner = random.choice(winners)

        if winner == 0:
            V = max(signals)
            total_profit += (V - my_bid)

    return total_profit / num_rounds

for factor in [0.85, 0.88, 0.90, 0.92, 0.94, 0.95]:
    strat = lambda x: 0 if x <= 10 else int(x * factor)
    prof = evaluate_best2(strat, 1000000)
    print(f"factor={factor}: profit = {prof:.4f}")
