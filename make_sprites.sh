#!/usr/bin/env bash

# Generate the individual image files
venv/bin/python make_ships.py &&
venv/bin/python make_lasers.py &&

# Create the ship spritesheet in a subshell
(
  cd public/img/ships &&
  montage $(ls ship*.png | sort -V) -background transparent -geometry 24x24+0+0 -tile 6 sheet.png
) &&

# Create the laser spritesheet in another subshell
(
  cd public/img/lasers &&
  montage $(ls laser*.png | sort -V) -background transparent -geometry 24x24+0+0 -tile 1 sheet.png
)

echo "Spritesheets created successfully!"