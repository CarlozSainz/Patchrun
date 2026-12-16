import random

def evaluate_strategy(candidate_bids, opponent_bids, num_rounds=200000):
    # candidate_bids is array of length 101
    # opponent_bids is array of length 101
    total_profit = 0.0
    wins = 0

    for _ in range(num_rounds):
        my_signal = random.randint(1, 100)
        my_bid = candidate_bids[my_signal]

        # 9 opponents
        opp_signals = [random.randint(1, 100) for _ in range(9)]
        opp_bids = [opponent_bids[s] for s in opp_signals]

        all_bids = opp_bids + [my_bid]
        max_b = max(all_bids)

        winners = [i for i, b in enumerate(all_bids) if b == max_b]
        if 9 in winners: # we are index 9
            winner = 9
            # tie resolution: random among winners
            if len(winners) > 1 and random.choice(winners) != 9:
                # we lost due to tie-break
                continue

            V = max([my_signal] + opp_signals)
            profit = V - my_bid
            total_profit += profit
            wins += 1

    return total_profit / num_rounds, wins / num_rounds

# Initialize opponent bids as 0.9 * x
opp_bids = [int(x * 0.9) for x in range(101)]

# Let's find best response table using local search / hill climbing for each x
current_bids = list(opp_bids)

print("Optimizing strategy against 0.9*x opponents...")
for x in range(1, 101):
    best_b = current_bids[x]
    best_profit, _ = evaluate_strategy(current_bids, opp_bids, num_rounds=20000)

    # Try neighboring bids for this x
    for b in range(max(0, x - 25), min(101, x + 5)):
        test_bids = list(current_bids)
        test_bids[x] = b
        prof, _ = evaluate_strategy(test_bids, opp_bids, num_rounds=20000)
        if prof > best_profit:
            best_profit = prof
            best_b = b
    current_bids[x] = best_b
    print(f"x={x}: best_bid={best_b}, profit={best_profit:.4f}")

print("Optimized bids for 1..100:", current_bids[1:])
