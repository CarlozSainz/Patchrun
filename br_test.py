import random

def best_response_vs_c(opp_c, num_rounds=200000):
    # Opponents bid int(s * opp_c)
    # Find optimal bid for each signal x from 1 to 100
    best_bids = {}
    for x in range(1, 101):
        best_b = 0
        max_prof = -1.0
        # test bids from max(0, x-50) to x
        for b in range(max(0, x - 40), x + 1):
            prof_sum = 0
            count = 0
            for _ in range(num_rounds // 100):
                my_signal = x
                opp_signals = [random.randint(1, 100) for _ in range(9)]
                opp_bids = [int(s * opp_c) for s in opp_signals]
                all_bids = opp_bids + [b]
                max_b = max(all_bids)
                winners = [i for i, val in enumerate(all_bids) if val == max_b]
                if 9 in winners:
                    if len(winners) == 1 or random.choice(winners) == 9:
                        V = max([my_signal] + opp_signals)
                        prof_sum += (V - b)
                    count += 1
            avg_p = prof_sum / max(1, count)
            if avg_p > max_prof:
                max_prof = avg_p
                best_b = b
        best_bids[x] = best_b
        print(f"x={x}, opp_c={opp_c} -> best_bid={best_b} (ratio {best_b/x:.3f}, profit {max_prof:.2f})")
    return best_bids

print("Finding best response against opp_c = 0.85...")
best_response_vs_c(0.85, 50000)
