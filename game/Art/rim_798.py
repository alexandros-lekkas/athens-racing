"""G29 798 wheel face. High, narrow slot. The channel widens once, halfway up the fork."""

PROFILE = [(32, 1, 10, -17, 1, 5), (48, 3, 18, -12, 3, 7),
            (66, 5, 25, -8, 5, 9), (94, 8, 31, -1, 7, 9),
            (110, 10, 33, 3, 8, 9), (117, 13, 34, 5, 6, 9),
            (125, 18, 35, 6, 5, 8), (161, 21, 40, 7, 6, 7),
            (211, 25, 48, 5, 7, 5), (245, 26, 54, 3, 7, 4)]


def build(w, low):
    return w.loft('798', low, PROFILE)
