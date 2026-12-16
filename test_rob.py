import random

def test_robustness_factor(factor):
    # Test against different opponent distributions
    distributions = [
        ("conservative [0.65, 0.80]", lambda: random.uniform(0.65, 0.80)),
        ("moderate [0.75, 0.88]", lambda: random.uniform(0.75, 0.88)),
        ("aggressive [0.80, 0.95]", lambda: random.uniform(0.80, 0.95)),
    ]

    for name, dist in distributions:
        total_profit = 0.0
        num_rounds = 500000
        for _ in range(num_rounds):
            opp_cs = [dist() for _ in range(9)]
            signals = [random.randint(1, 100) for _ in range(10)]

            my_bid = int(signals[0] * factor) if signals[0] > 10 else 0
            opp_bids = [int(signals[i] * opp_cs[i-1]) if signals[i] > 10 else 0 for i in range(1, 10)]

            bids = [my_bid] + opp_bids
            max_b = max(bids)
            winners = [i for i, b in enumerate(bids) if b == max_b]
            winner = random.choice(winners)

            if winner == 0:
                V = max(signals)
                total_profit += (V - my_bid)

        print(f"Factor {factor} vs {name}: profit/auction = {total_profit / num_rounds:.4f}")

for f in [0.85, 0.88, 0.90]:
    test_robustness_factor(f)
