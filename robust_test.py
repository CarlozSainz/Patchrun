import random

def evaluate_robustness(my_strat, num_rounds=1000000):
    # Opponents use random c uniformly chosen between 0.65 and 0.85 each round
    total_profit = 0.0
    for _ in range(num_rounds):
        opp_cs = [random.uniform(0.65, 0.85) for _ in range(9)]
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

for c in [0.65, 0.68, 0.70, 0.72, 0.75, 0.78, 0.80]:
    prof = evaluate_robustness(lambda x: int(x * c), 1000000)
    print(f"c={c}: profit per auction vs mixed opponents = {prof:.4f}")
