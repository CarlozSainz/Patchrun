import random

def simulate_auction(strategies, num_rounds=100000):
    num_players = len(strategies)
    profits = [0.0] * num_players

    for _ in range(num_rounds):
        signals = [random.randint(1, 100) for _ in range(num_players)]
        bids = [strategies[i](signals[i]) for i in range(num_players)]

        max_bid = max(bids)
        winners = [i for i, b in enumerate(bids) if b == max_bid]
        winner = random.choice(winners)

        V = max(signals)
        profit = V - bids[winner]
        profits[winner] += profit

    return [p / num_rounds for p in profits]

def baseline_strat(x):
    return int(x * 0.9)

strategies = [baseline_strat for _ in range(10)]
print("Simulating baseline strategies (0.9 * x)...")
print("Average profits:", simulate_auction(strategies, num_rounds=50000))
