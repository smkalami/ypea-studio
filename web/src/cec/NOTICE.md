<!-- Written by web/scripts/make_cec_data.py from ypea's notice. Do not edit it here. -->

The files of this folder hold the official input data of the CEC 2017 and CEC 2022 suites, as the ypea package ships it (ypea/benchmarks/data). Each file `<suite>/f<number>_d<dimension>.bin` holds what one function reads at one dimension, sliced as ypea reads it, as little-endian float64 numbers in this order: the shift vectors, the rotation matrices (row major), the shuffle data (1 based, only for the functions that use it) and the location of the optimum. No value was changed.

ypea's notice of the data follows.

## CEC benchmark data

The files in this folder hold the official input data of two benchmark suites:

- `cec2017.npz`: the shift vectors, rotation matrices and shuffle data of the CEC 2017 competition on single objective bound constrained numerical optimization. Source: https://github.com/P-N-Suganthan/CEC2017-BoundContrained (`codes.rar`, folder `C version/input_data`).

- `cec2022.npz`: the same data for the CEC 2022 competition on single objective bound constrained numerical optimization. Source: https://github.com/P-N-Suganthan/2022-SO-BO (`CEC2022.zip`, folder `C-Code/input_data`).

The data was created by the competition organizers, and all credit for it goes to them:

- N. H. Awad, M. Z. Ali, P. N. Suganthan, J. J. Liang and B. Y. Qu, "Problem Definitions and Evaluation Criteria for the CEC 2017 Special Session and Competition on Single Objective Real-Parameter Numerical Optimization", Technical Report, Nanyang Technological University, Singapore, 2016.

- A. Kumar, K. V. Price, A. W. Mohamed, A. A. Hadi and P. N. Suganthan, "Problem Definitions and Evaluation Criteria for the CEC 2022 Special Session and Competition on Single Objective Bound Constrained Numerical Optimization", Technical Report, Nanyang Technological University, Singapore, 2021.

The data is redistributed unchanged, in a compressed NumPy format. Each text file of the official `input_data` folder is one array named after the file without `.txt` (for example `M_5_D10` or `shift_data_21`), with the rows and columns of the file. Rotation matrices and shift vectors are stored as float64, and shuffle data as int64.

Please cite the technical report of a suite when you publish results obtained with it.
