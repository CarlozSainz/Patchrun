import random

def run_br():
    # Bids table for x in 0..100 (index 0 unused or 0)
    # Start with b(x) = 0.8 * x
    current_bids = [int(x * 0.8) for x in range(101)]
    current_bids[0] = 0

    num_rounds = 300000

    for iteration in range(1, 11):
        new_bids = list(current_bids)
        # Pre-generate opponent signals for speed
        # Opponents: 9 players
        opp_signals_batch = [[random.randint(1, 100) for _ in range(9)] for _ in range(num_rounds)]
        my_signals_batch = [random.randint(1, 100) for _ in range(num_rounds)]

        # For each possible signal x from 1 to 100, find best bid
        for x in range(1, 101):
            best_b = current_bids[x]
            best_profit = -1.0

            # Test candidate bids around current_bids[x] or a range
            # Range of candidate bids to test for signal x
            min_b = max(0, x - 25)
            max_b = min(x + 5, 101)

            # Evaluate candidates
            candidate_profits = {}
            for b in range(min_b, max_b):
                candidate_profits[b] = 0.0

            # Run simulation rounds where my_signal == x
            # Filter or count matches
            count = 0
            for i in range(num_rounds):
                if my_signals_batch[i] != x:
                    continue
                count += 1
                opp_sigs = opp_signals_batch[i]
                opp_bids = [current_bids[s] for s in opp_sigs]
                V = max([x] + opp_sigs)

                for b in candidate_profits:
                    all_b = opp_bids + [b]
                    max_hb = max(all_b)
                    winners = [idx for idx, val in enumerate(all_b) if val == max_hb]
                    if 9 in winners:
                        if len(winners) == 1 or random.choice(winners) == 9:
                            candidate_profits[b] += (V - b)

            if count > 0:
                for b in candidate_profits:
                    candidate_profits[b] /= count
                best_b = max(candidate_profits, key=candidate_profits.get)
                new_bids[x] = best_b

        print(f"Iteration {iteration}: bids[1..100] = {new_bids[1:]}")
        current_bids = new_bids

run_br()
