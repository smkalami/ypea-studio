// Written by make_applications.ts. Do not edit it: a test compares it with the project files.
export const APPLICATIONS = [
  {
    "id": "dispatch",
    "name": "Economic dispatch",
    "description": "Share a demand of 1263 MW among 6 generating units at the lowest fuel cost, with transmission losses and prohibited operating zones. The test system of Gaing (2003), from the application examples of the ypea documentation."
  },
  {
    "id": "cities51",
    "name": "Traveling salesman, 51 cities",
    "description": "Find the shortest round trip through 51 cities with whole-number coordinates on a 100 by 100 km square, drawn by the Traveling Salesman generator of YPEA Studio with seed 51. The application example of the ypea documentation solves the TSPLIB instance eil51 instead, which you can import from TSPLIB through File > Open."
  },
  {
    "id": "coloring",
    "name": "Graph coloring",
    "description": "Give each square of a 6 by 6 chessboard one of 7 colors, with as few pairs of squares of one color on the same row, column or diagonal as possible. A coloring with none exists. Square r * 6 + c is row r, column c. The queen graph queen6_6 of the DIMACS benchmarks, from the application examples of the ypea documentation. Row i of the table adjacent marks the squares that square i attacks, for the drawing."
  },
  {
    "id": "pid",
    "name": "PID tuning",
    "description": "Tune the three gains of a PID controller for a step of the set point: the smallest ITAE, with at most 5 percent overshoot and a control signal within 10. From the application examples of the ypea documentation."
  },
  {
    "id": "inventory",
    "name": "Inventory control",
    "description": "Set the reorder point s and the order size q of a warehouse (position 0) and its four shops, for the lowest mean cost per day of holding stock, ordering and lost sales over 60 scenarios of random demand. From the application examples of the ypea documentation."
  },
  {
    "id": "antenna",
    "name": "Antenna array",
    "description": "Switch pairs of elements of a symmetric antenna array of 100 elements on or off, for the lowest side lobe against the main beam. The value is a ratio: 0.1 is -20 dB, and the best published -21.33 dB is 0.0858. From the application examples of the ypea documentation."
  },
  {
    "id": "vrptw",
    "name": "Routing with time windows",
    "description": "Put 25 customers in one order, which is cut in the best way into routes of vehicles that carry at most 200 units and keep every time window. Customer i is row i + 1 of the tables. The first 25 customers of Solomon's instance C101, from the application examples of the ypea documentation."
  }
];
