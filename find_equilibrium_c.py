import random

def find_best_response_c(opp_c, num_rounds=300000):
    # Test candidate multipliers c_my from 0.3 to 0.9
    best_c = 0.5
    max_prof = -1.0

    # We can test candidate c values
    candidate_c_list = [0.30, 0.35, 0.40, 0.42, 0.44, 0.46, 0.48, 0.50, 0.52, 0.54, 0.56, 0.58, 0.60, 0.65, 0.70]

    for c_my in candidate_c_list:
        prof_sum = 0.0
        for _ in range(num_rounds):
            my_signal = random.randint(1, 100)
            my_bid = int(my_signal * c_my)

            opp_signals = [random.randint(1, 100) for _ in range(9)]
            opp_bids = [int(s * opp_c) for s in opp_signals]

            all_bids = opp_bids + [my_bid]
            max_b = max(all_bids)
            winners = [i for i, b in enumerate(all_bids) if b == max_b]

            if 9 in winners:
                if len(winners) == 1 or random.choice(winners) == 9:
                    V = max([my_signal] + opp_signals)
                    prof_sum += (V - my_bid)

        avg_prof = prof_sum / num_rounds
        if avg_prof > max_prof:
            max_prof = avg_prof
            best_c = c_my

    return best_c, max_prof

for opp_c in [0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80]:
    br_c, prof = find_best_response_c(opp_c, 100000)
    print(f"Opponent c={opp_c} -> Best response c={br_c} (profit {prof:.4f})")
