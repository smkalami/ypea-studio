# Exported from YPEA Studio 0.4.0. Tested with ypea 1.1.0, which needs Python 3.10 or newer.
# Install it with: pip install ypea==1.1.0
#
# Routing with time windows
# Put 25 customers in one order, which is cut in the best way into routes of vehicles that carry at
# most 200 units and keep every time window. Customer i is row i + 1 of the tables. The first 25
# customers of Solomon's instance C101, from the application examples of the ypea documentation.
#
# Running this file repeats the run of the app with the same solver, settings, budget and seed.
# How closely the Python run follows the app:
# - With CMA-ES (ypea.CMAES) the two runs agree within a small tolerance, which grows with the
#   length of the run: about 1e-11 of the best value after 1000 evaluations.
# - With IPOP-CMA-ES (ypea.IPOPCMAES) the same holds, since each of its runs is CMA-ES. Its
#   restarts came at the same evaluations as in the app in all 40 measured runs.
# - With FA (ypea.FA) the two runs agree to the last digits, not exactly: about 3e-14 of the
#   best value after 3000 evaluations, because its attraction uses exp.
# - With Ant System, ACS and MMAS (ypea.AntSystem, ypea.AntColonySystem and
#   ypea.MaxMinAntSystem) the two runs can drift in a late digit, because they raise numbers to
#   powers such as beta = 5.
# - With NSGA-II, NSGA-III, SPEA2 and MOEA/D (ypea.NSGAII, ypea.NSGAIII, ypea.SPEA2 and
#   ypea.MOEAD) the same solutions enter and leave the front at the same evaluations, and their
#   values agree to the last digits, not exactly, because SBX and polynomial mutation raise
#   numbers to the powers eta + 1 and 1 / (eta + 1). With both eta at 0 the two runs are the
#   same, number for number.
# - With MOPSO (ypea.MOPSO) the same holds, because its mutation probability is the power
#   (1 - t) ** (5 / mutation_decay). With mutation_decay 0 or 5 the two runs are the same.
# - With every other solver the two runs are the same, number for number.
# - Functions such as exp, log, sin, cos and tan, a power other than 2, and the square of a single
#   number can differ in the last digit between the two languages. A run that uses them can
#   then take a slightly different path. Write x * x for a square that must be exact.
#
# The solver of this run is ypea.SA.
# In the app it gave the objective value 191.81361977865618 after 100000 evaluations.

import json
import os
import sys

import numpy as np
import ypea


# The data

# Table nodes
x = np.array([
    40, 45, 45, 42, 42, 42, 40, 40, 38, 38, 35, 35, 25, 22, 22, 20, 20, 18, 15, 15, 30, 30, 28, 28,
    25, 25,
], dtype=float)
y = np.array([
    50, 68, 70, 66, 68, 65, 69, 66, 68, 70, 66, 69, 85, 75, 85, 80, 85, 75, 75, 80, 50, 52, 52, 55,
    50, 52,
], dtype=float)
demand = np.array([
    0, 10, 30, 10, 10, 10, 20, 20, 20, 10, 10, 10, 20, 30, 10, 40, 40, 20, 20, 10, 10, 20, 20, 10,
    10, 40,
], dtype=float)  # units
ready = np.array([
    0, 912, 825, 65, 727, 15, 621, 170, 255, 534, 357, 448, 652, 30, 567, 384, 475, 99, 179, 278,
    10, 914, 812, 732, 65, 169,
], dtype=float)
due = np.array([
    1236, 967, 870, 146, 782, 67, 702, 225, 324, 605, 410, 505, 721, 92, 620, 429, 528, 148, 254,
    345, 73, 965, 883, 777, 144, 224,
], dtype=float)
service = np.array([
    0, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90,
    90, 90,
], dtype=float)

# Table distance
distance = np.array([
    [
        0, 18.681541692269406, 20.615528128088304, 16.1245154965971, 18.110770276274835,
        15.132745950421556, 19, 16, 18.110770276274835, 20.09975124224178, 16.76305461424021,
        19.6468827043885, 38.07886552931954, 30.805843601498726, 39.35733730830886,
        36.05551275463989, 40.311288741492746, 33.301651610693426, 35.35533905932738,
        39.05124837953327, 10, 10.198039027185569, 12.165525060596439, 13, 15, 15.132745950421556,
    ],
    [
        18.681541692269406, 0, 2, 3.605551275463989, 3, 4.242640687119285, 5.0990195135927845,
        5.385164807134504, 7, 7.280109889280518, 10.198039027185569, 10.04987562112089,
        26.248809496813376, 24.041630560342615, 28.600699292150182, 27.730849247724095,
        30.23243291566195, 27.892651361962706, 30.805843601498726, 32.31098884280702,
        23.430749027719962, 21.93171219946131, 23.345235059857504, 21.400934559032695,
        26.90724809414742, 25.612496949731394,
    ],
    [
        20.615528128088304, 2, 0, 5, 3.605551275463989, 5.830951894845301, 5.0990195135927845,
        6.4031242374328485, 7.280109889280518, 7, 10.770329614269007, 10.04987562112089, 25,
        23.53720459187964, 27.459060435491963, 26.92582403567252, 29.154759474226502,
        27.459060435491963, 30.4138126514911, 31.622776601683793, 25, 23.430749027719962,
        24.758836806279895, 22.67156809750927, 28.284271247461902, 26.90724809414742,
    ],
    [
        16.1245154965971, 3.605551275463989, 5, 0, 2, 1, 3.605551275463989, 2, 4.47213595499958,
        5.656854249492381, 7, 7.615773105863909, 25.495097567963924, 21.93171219946131,
        27.586228448267445, 26.076809620810597, 29.068883707497267, 25.632011235952593,
        28.460498941515414, 30.4138126514911, 20, 18.439088914585774, 19.79898987322333,
        17.804493814764857, 23.345235059857504, 22.02271554554524,
    ],
    [
        18.110770276274835, 3, 3.605551275463989, 2, 0, 3, 2.23606797749979, 2.8284271247461903, 4,
        4.47213595499958, 7.280109889280518, 7.0710678118654755, 24.041630560342615,
        21.18962010041709, 26.248809496813376, 25.059928172283335, 27.80287754891569, 25,
        27.892651361962706, 29.546573405388315, 21.633307652783937, 20, 21.2602916254693,
        19.1049731745428, 24.758836806279895, 23.345235059857504,
    ],
    [
        15.132745950421556, 4.242640687119285, 5.830951894845301, 1, 3, 0, 4.47213595499958,
        2.23606797749979, 5, 6.4031242374328485, 7.0710678118654755, 8.06225774829855,
        26.248809496813376, 22.360679774997898, 28.284271247461902, 26.627053911388696,
        29.732137494637012, 26, 28.792360097775937, 30.886890422961002, 19.209372712298546,
        17.69180601295413, 19.1049731745428, 17.204650534085253, 22.67156809750927,
        21.400934559032695,
    ],
    [
        19, 5.0990195135927845, 5.0990195135927845, 3.605551275463989, 2.23606797749979,
        4.47213595499958, 0, 3, 2.23606797749979, 2.23606797749979, 5.830951894845301, 5,
        21.93171219946131, 18.973665961010276, 24.08318915758459, 22.825424421026653,
        25.612496949731394, 22.80350850198276, 25.709920264364882, 27.313000567495326,
        21.470910553583888, 19.72308292331602, 20.808652046684813, 18.439088914585774,
        24.20743687382041, 22.67156809750927,
    ],
    [
        16, 5.385164807134504, 6.4031242374328485, 2, 2.8284271247461903, 2.23606797749979, 3, 0,
        2.8284271247461903, 4.47213595499958, 5, 5.830951894845301, 24.20743687382041,
        20.12461179749811, 26.1725046566048, 24.413111231467404, 27.586228448267445,
        23.769728648009426, 26.570660511172846, 28.653097563788805, 18.867962264113206,
        17.204650534085253, 18.439088914585774, 16.278820596099706, 21.93171219946131,
        20.518284528683193,
    ],
    [
        18.110770276274835, 7, 7.280109889280518, 4.47213595499958, 4, 5, 2.23606797749979,
        2.8284271247461903, 0, 2, 3.605551275463989, 3.1622776601683795, 21.400934559032695,
        17.46424919657298, 23.345235059857504, 21.633307652783937, 24.758836806279895,
        21.18962010041709, 24.041630560342615, 25.942243542145693, 19.697715603592208,
        17.88854381999832, 18.867962264113206, 16.401219466856727, 22.20360331117452,
        20.615528128088304,
    ],
    [
        20.09975124224178, 7.280109889280518, 7, 5.656854249492381, 4.47213595499958,
        6.4031242374328485, 2.23606797749979, 4.47213595499958, 2, 0, 5, 3.1622776601683795,
        19.849433241279208, 16.76305461424021, 21.93171219946131, 20.591260281974,
        23.430749027719962, 20.615528128088304, 23.53720459187964, 25.079872407968907,
        21.540659228538015, 19.697715603592208, 20.591260281974, 18.027756377319946,
        23.853720883753127, 22.20360331117452,
    ],
    [
        16.76305461424021, 10.198039027185569, 10.770329614269007, 7, 7.280109889280518,
        7.0710678118654755, 5.830951894845301, 5, 3.605551275463989, 5, 0, 3, 21.470910553583888,
        15.811388300841896, 23.021728866442675, 20.518284528683193, 24.20743687382041,
        19.235384061671343, 21.93171219946131, 24.413111231467404, 16.76305461424021,
        14.866068747318506, 15.652475842498529, 13.038404810405298, 18.867962264113206,
        17.204650534085253,
    ],
    [
        19.6468827043885, 10.04987562112089, 10.04987562112089, 7.615773105863909,
        7.0710678118654755, 8.06225774829855, 5, 5.830951894845301, 3.1622776601683795,
        3.1622776601683795, 3, 0, 18.867962264113206, 14.317821063276353, 20.615528128088304,
        18.601075237738275, 21.93171219946131, 18.027756377319946, 20.8806130178211,
        22.825424421026653, 19.6468827043885, 17.72004514666935, 18.384776310850235,
        15.652475842498529, 21.470910553583888, 19.72308292331602,
    ],
    [
        38.07886552931954, 26.248809496813376, 25, 25.495097567963924, 24.041630560342615,
        26.248809496813376, 21.93171219946131, 24.20743687382041, 21.400934559032695,
        19.849433241279208, 21.470910553583888, 18.867962264113206, 0, 10.44030650891055, 3,
        7.0710678118654755, 5, 12.206555615733702, 14.142135623730951, 11.180339887498949,
        35.35533905932738, 33.37663853655727, 33.13608305156178, 30.14962686336267, 35, 33,
    ],
    [
        30.805843601498726, 24.041630560342615, 23.53720459187964, 21.93171219946131,
        21.18962010041709, 22.360679774997898, 18.973665961010276, 20.12461179749811,
        17.46424919657298, 16.76305461424021, 15.811388300841896, 14.317821063276353,
        10.44030650891055, 0, 10, 5.385164807134504, 10.198039027185569, 4, 7, 8.602325267042627,
        26.248809496813376, 24.351591323771842, 23.769728648009426, 20.8806130178211,
        25.179356624028344, 23.194827009486403,
    ],
    [
        39.35733730830886, 28.600699292150182, 27.459060435491963, 27.586228448267445,
        26.248809496813376, 28.284271247461902, 24.08318915758459, 26.1725046566048,
        23.345235059857504, 21.93171219946131, 23.021728866442675, 20.615528128088304, 3, 10, 0,
        5.385164807134504, 2, 10.770329614269007, 12.206555615733702, 8.602325267042627,
        35.90264614203248, 33.95585369269929, 33.54101966249684, 30.59411708155671,
        35.12833614050059, 33.13608305156178,
    ],
    [
        36.05551275463989, 27.730849247724095, 26.92582403567252, 26.076809620810597,
        25.059928172283335, 26.627053911388696, 22.825424421026653, 24.413111231467404,
        21.633307652783937, 20.591260281974, 20.518284528683193, 18.601075237738275,
        7.0710678118654755, 5.385164807134504, 5.385164807134504, 0, 5, 5.385164807134504,
        7.0710678118654755, 5, 31.622776601683793, 29.732137494637012, 29.120439557122072,
        26.248809496813376, 30.4138126514911, 28.442925306655784,
    ],
    [
        40.311288741492746, 30.23243291566195, 29.154759474226502, 29.068883707497267,
        27.80287754891569, 29.732137494637012, 25.612496949731394, 27.586228448267445,
        24.758836806279895, 23.430749027719962, 24.20743687382041, 21.93171219946131, 5,
        10.198039027185569, 2, 5, 0, 10.198039027185569, 11.180339887498949, 7.0710678118654755,
        36.40054944640259, 34.48187929913333, 33.95585369269929, 31.04834939252005,
        35.35533905932738, 33.37663853655727,
    ],
    [
        33.301651610693426, 27.892651361962706, 27.459060435491963, 25.632011235952593, 25, 26,
        22.80350850198276, 23.769728648009426, 21.18962010041709, 20.615528128088304,
        19.235384061671343, 18.027756377319946, 12.206555615733702, 4, 10.770329614269007,
        5.385164807134504, 10.198039027185569, 0, 3, 5.830951894845301, 27.730849247724095,
        25.942243542145693, 25.079872407968907, 22.360679774997898, 25.96150997149434,
        24.041630560342615,
    ],
    [
        35.35533905932738, 30.805843601498726, 30.4138126514911, 28.460498941515414,
        27.892651361962706, 28.792360097775937, 25.709920264364882, 26.570660511172846,
        24.041630560342615, 23.53720459187964, 21.93171219946131, 20.8806130178211,
        14.142135623730951, 7, 12.206555615733702, 7.0710678118654755, 11.180339887498949, 3, 0, 5,
        29.154759474226502, 27.459060435491963, 26.419689627245813, 23.853720883753127,
        26.92582403567252, 25.079872407968907,
    ],
    [
        39.05124837953327, 32.31098884280702, 31.622776601683793, 30.4138126514911,
        29.546573405388315, 30.886890422961002, 27.313000567495326, 28.653097563788805,
        25.942243542145693, 25.079872407968907, 24.413111231467404, 22.825424421026653,
        11.180339887498949, 8.602325267042627, 8.602325267042627, 5, 7.0710678118654755,
        5.830951894845301, 5, 0, 33.54101966249684, 31.76476034853718, 30.870698080866262,
        28.178005607210743, 31.622776601683793, 29.732137494637012,
    ],
    [
        10, 23.430749027719962, 25, 20, 21.633307652783937, 19.209372712298546, 21.470910553583888,
        18.867962264113206, 19.697715603592208, 21.540659228538015, 16.76305461424021,
        19.6468827043885, 35.35533905932738, 26.248809496813376, 35.90264614203248,
        31.622776601683793, 36.40054944640259, 27.730849247724095, 29.154759474226502,
        33.54101966249684, 0, 2, 2.8284271247461903, 5.385164807134504, 5, 5.385164807134504,
    ],
    [
        10.198039027185569, 21.93171219946131, 23.430749027719962, 18.439088914585774, 20,
        17.69180601295413, 19.72308292331602, 17.204650534085253, 17.88854381999832,
        19.697715603592208, 14.866068747318506, 17.72004514666935, 33.37663853655727,
        24.351591323771842, 33.95585369269929, 29.732137494637012, 34.48187929913333,
        25.942243542145693, 27.459060435491963, 31.76476034853718, 2, 0, 2, 3.605551275463989,
        5.385164807134504, 5,
    ],
    [
        12.165525060596439, 23.345235059857504, 24.758836806279895, 19.79898987322333,
        21.2602916254693, 19.1049731745428, 20.808652046684813, 18.439088914585774,
        18.867962264113206, 20.591260281974, 15.652475842498529, 18.384776310850235,
        33.13608305156178, 23.769728648009426, 33.54101966249684, 29.120439557122072,
        33.95585369269929, 25.079872407968907, 26.419689627245813, 30.870698080866262,
        2.8284271247461903, 2, 0, 3, 3.605551275463989, 3,
    ],
    [
        13, 21.400934559032695, 22.67156809750927, 17.804493814764857, 19.1049731745428,
        17.204650534085253, 18.439088914585774, 16.278820596099706, 16.401219466856727,
        18.027756377319946, 13.038404810405298, 15.652475842498529, 30.14962686336267,
        20.8806130178211, 30.59411708155671, 26.248809496813376, 31.04834939252005,
        22.360679774997898, 23.853720883753127, 28.178005607210743, 5.385164807134504,
        3.605551275463989, 3, 0, 5.830951894845301, 4.242640687119285,
    ],
    [
        15, 26.90724809414742, 28.284271247461902, 23.345235059857504, 24.758836806279895,
        22.67156809750927, 24.20743687382041, 21.93171219946131, 22.20360331117452,
        23.853720883753127, 18.867962264113206, 21.470910553583888, 35, 25.179356624028344,
        35.12833614050059, 30.4138126514911, 35.35533905932738, 25.96150997149434,
        26.92582403567252, 31.622776601683793, 5, 5.385164807134504, 3.605551275463989,
        5.830951894845301, 0, 2,
    ],
    [
        15.132745950421556, 25.612496949731394, 26.90724809414742, 22.02271554554524,
        23.345235059857504, 21.400934559032695, 22.67156809750927, 20.518284528683193,
        20.615528128088304, 22.20360331117452, 17.204650534085253, 19.72308292331602, 33,
        23.194827009486403, 33.13608305156178, 28.442925306655784, 33.37663853655727,
        24.041630560342615, 25.079872407968907, 29.732137494637012, 5.385164807134504, 5, 3,
        4.242640687119285, 2, 0,
    ],
], dtype=float)


# The functions, as they are written in the app

def total_distance(order):
    n = len(order)
    place = ops.arange(n + 1)
    # best[j]: the shortest distance that serves the first j customers of the order
    best = ops.where(place == 0, 0.0, ops.inf)
    for i in range(n):
        # a route that starts with customer i of the order, and grows while it is allowed
        load = 0.0
        time = 0.0
        length = 0.0
        previous = 0
        allowed = True
        for j in range(i, n):
            if allowed:
                customer = order[j] + 1
                load += demand[customer]
                start = max(time + distance[previous, customer], ready[customer])
                if load > 200 or start > due[customer]:
                    # more customers only make the route later and fuller
                    allowed = False
                else:
                    time = start + service[customer]
                    length += distance[previous, customer]
                    previous = customer
                    if time + distance[customer, 0] > due[0]:
                        # back at the depot too late
                        allowed = False
                    else:
                        total = best[i] + length + distance[customer, 0]
                        if total < best[j + 1]:
                            best = ops.where(place == j + 1, total, best)
    return best[n]

def details(order):
    # the cut of total_distance, which also counts the vehicles
    n = len(order)
    place = ops.arange(n + 1)
    best = ops.where(place == 0, 0.0, ops.inf)
    vehicles = ops.zeros(n + 1)
    for i in range(n):
        load = 0.0
        time = 0.0
        length = 0.0
        previous = 0
        allowed = True
        for j in range(i, n):
            if allowed:
                customer = order[j] + 1
                load += demand[customer]
                start = max(time + distance[previous, customer], ready[customer])
                if load > 200 or start > due[customer]:
                    allowed = False
                else:
                    time = start + service[customer]
                    length += distance[previous, customer]
                    previous = customer
                    if time + distance[customer, 0] > due[0]:
                        allowed = False
                    else:
                        total = best[i] + length + distance[customer, 0]
                        if total < best[j + 1]:
                            best = ops.where(place == j + 1, total, best)
                            vehicles = ops.where(place == j + 1, vehicles[i] + 1, vehicles)
    return {
        "Total distance": best[n],
        "Vehicles": vehicles[n],
        "Shortest distance that serves the first customers of the order": best,
    }


# The problem

def objective(sol):
    # The value to minimize.
    order = sol.order
    return total_distance(order)


# The run

def main():
    # a name or a unit that the console cannot show must not stop the script
    try:
        sys.stdout.reconfigure(errors="replace")
    except AttributeError:  # an output without this setting, as in a notebook
        pass
    if ypea.__version__ != "1.1.0":
        print("Note: this script was tested with ypea 1.1.0, and ypea " + ypea.__version__,
              "is installed. The numbers can differ.", file=sys.stderr)

    problem = ypea.Problem(
        [
            ypea.Permutation("order", n=25),
        ],
        objective,
        sense="min",
    )
    solver = ypea.SA(
        pop_size=10,
        max_sub_iter=10,
        initial_temp=10,
        final_temp=0.01,
        move_count=5,
        selection="chain",
        mutation_rate=0.1,
        mutation_step_size=0.3,
        mutation_step_size_damp=1,
        space="native",
        max_nfe=100000,  # the budget, in evaluations
    )
    base_seed = 1  # the seed of the experiment in the app
    run_index = 0  # which run of the experiment this is, counted from 0
    seed = ypea.StudioRng(ypea.derive_seed(base_seed, run_index))
    # as in the app, a candidate that divides by zero counts as the worst, without a warning
    with np.errstate(all="ignore"):
        result = solver.solve(problem, seed=seed)

    best = result.best.solution
    f = result.best.obj_value
    print("Best feasible solution found")
    print("Objective:", f)
    print("Solution:")
    print("  order =", best.order)
    # the named results of the best solution, from the function details as the app shows them
    print("Details:")
    for name, value in details(best.order).items():
        print("  " + name + ":", value)
    print("Evaluations:", result.nfe, "of", 100000)
    # the objective value of the baseline, as the app computed it
    print("Baseline (Best nearest-neighbor order):", 326.48948910665706)
    print("  This run minus it:", f - 326.48948910665706)
    # the objective value of the reference, as the app computed it
    print("Reference (Best known plan, with 3 vehicles):", 191.8136197786562)
    print("  This run minus it:", f - 191.8136197786562)

    # for programs that read the result: set the environment variable YPEA_STUDIO_JSON to get
    # one more line, the whole result as JSON with every digit
    if os.environ.get("YPEA_STUDIO_JSON"):
        print(json.dumps(result.to_dict()))


# The ops functions of the app. Each one is the NumPy function of the same name. They are made
# inside a function and live only in ops, so that sum, min, max, abs, len and range keep their
# Python meaning in the rest of this file.
def make_ops():
    """The `ops` namespace of the limited Python syntax, defined in real Python.

    An exported script carries this module, and the Studio translator must give the same values.
    Every function is the NumPy function of the same name, restricted to what the app supports.
    """

    import numpy as np

    pi, e, inf = np.pi, np.e, np.inf

    def array(values):
        return np.array(values, dtype=float)

    def zeros(n):
        return np.zeros(int(n))

    def ones(n):
        return np.ones(int(n))

    def arange(n):
        return np.arange(int(n))

    # reductions: a list, or a table with axis=0 (down the columns) or axis=1 (along the rows)
    def sum(a, axis=None):  # noqa: A001
        return np.sum(a, axis=axis)

    def mean(a, axis=None):
        return np.mean(a, axis=axis)

    def prod(a, axis=None):
        return np.prod(a, axis=axis)

    def min(a, axis=None):  # noqa: A001
        return np.min(a, axis=axis)

    def max(a, axis=None):  # noqa: A001
        return np.max(a, axis=axis)

    # positions: lists only
    def _list(a):
        a = np.asarray(a)
        if a.ndim != 1:
            raise ValueError("this function needs a list")
        return a

    def argmin(a):
        return int(np.argmin(_list(a)))

    def argmax(a):
        return int(np.argmax(_list(a)))

    def argsort(a):
        return np.argsort(_list(a), kind="stable")

    def sort(a):
        return np.sort(_list(a), kind="stable")

    def cumsum(a):
        return np.cumsum(_list(a))

    def roll(a, k):
        return np.roll(_list(a), int(k))

    # element by element
    sqrt, floor, ceil, sign = np.sqrt, np.floor, np.ceil, np.sign
    abs = np.abs  # noqa: A001
    round = np.round  # noqa: A001
    minimum, maximum, clip, where = np.minimum, np.maximum, np.clip, np.where
    exp, log, sin, cos, tan = np.exp, np.log, np.sin, np.cos, np.tan

    def dot(a, b):
        a, b = np.asarray(a), np.asarray(b)
        if b.ndim != 1 or a.ndim not in (1, 2):
            raise ValueError("ops.dot needs two lists, or a table and a list")
        return np.dot(a, b)

    import builtins
    import types

    return types.SimpleNamespace(**builtins.locals())


ops = make_ops()


if __name__ == "__main__":
    main()
