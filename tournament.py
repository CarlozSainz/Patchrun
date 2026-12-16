import random

def run_tournament(strategies_dict, num_rounds=500000):
    names = list(strategies_dict.keys())
    total_profits = {name: 0.0 for name in names}
    total_auctions = {name: 0 for name in names}

    for _ in range(num_rounds):
        room_names = [random.choice(names) for _ in range(10)]
        signals = [random.randint(1, 100) for _ in range(10)]
        bids = [strategies_dict[name](signals[i]) for i, name in enumerate(room_names)]

        max_b = max(bids)
        winners = [i for i, b in enumerate(bids) if b == max_b]
        winner = random.choice(winners)

        V = max(signals)
        profit = V - bids[winner]

        for i, name in enumerate(room_names):
            total_auctions[name] += 1
            if i == winner:
                total_profits[name] += profit

    results = {}
    for name in names:
        results[name] = total_profits[name] / total_auctions[name]
    return results

strategies = {
    "c_0.60": lambda x: int(x * 0.60),
    "c_0.65": lambda x: int(x * 0.65),
    "c_0.68": lambda x: int(x * 0.68),
    "c_0.70": lambda x: int(x * 0.70),
    "c_0.72": lambda x: int(x * 0.72),
    "c_0.75": lambda x: int(x * 0.75),
    "c_0.80": lambda x: int(x * 0.80),
}

print("Running tournament (profit per auction)...")
results = run_tournament(strategies, num_rounds=1000000)
for name, avg_p in sorted(results.items(), key=lambda item: item[1], reverse=True):
    print(f"{name}: average profit per auction = {avg_p:.4f}")
