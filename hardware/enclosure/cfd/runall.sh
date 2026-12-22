#!/bin/sh
cd /home/claude/cfd
for L in A_current B_datasheet C_low_in_high_out; do
  OMP_NUM_THREADS=2 ./lbm runs/$L > runs/$L/stdout.txt 2>&1
  echo "$L exit $?" >> runs/status.txt
done
