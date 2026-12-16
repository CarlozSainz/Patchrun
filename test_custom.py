import random

def test_custom_strategies(num_rounds=1000000):
    def strat1(x):
        return int(x * 0.80)

    def strat2(x):
        if x <= 20:
            return 0
        return int(x * 0.85)

    def strat3(x):
        return int(x * 0.85)

    def strat4(x):
        return int(x * 0.82)

    strategies = {"s_0.80": strat1, "s_piecewise": strat2, "s_0.85": strat3, "s_0.82": strat4}
    names = list(strategies.keys())
    total_profits = {name: 0.0 for name in names}
    total_auctions = {name: 0 for name in names}

    for _ in range(num_rounds):
        room_names = [random.choice(names) for _ in range(10)]
        signals = [random.randint(1, 100) for _ in range(10)]
        bids = [strategies[name](signals[i]) for i, name in enumerate(room_names)]

        max_b = max(bids)
        winners = [i for i, b in enumerate(bids) if b == max_b]
        winner = random.choice(winners)

        V = max(signals)
        profit = V - bids[winner]

        for i, name in enumerate(room_names):
            total_auctions[name] += 1
            if i == winner:
                total_profits[name] += profit

    for name in names:
        print(f"{name}: profit per auction = {total_profits[name] / total_auctions[name]:.4f}")

test_custom_strategies()
