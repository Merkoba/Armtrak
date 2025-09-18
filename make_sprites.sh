#!/usr/bin/env bash

venv/bin/python copy_source.py &&

(
  cd public/img/ships &&
  montage $(ls ship*.png | sort -V) -background transparent -geometry 24x24+0+0 -tile 6 sheet.png
) &&

(
  cd public/img/lasers &&
  montage $(ls laser*.png | sort -V) -background transparent -geometry 24x24+0+0 -tile 1 sheet.png
)

(
  cd public/img/charges &&
  montage $(ls charge*.png | sort -V) -background transparent -geometry 24x24+0+0 -tile 1 sheet.png
)

(
  cd public/img/warps &&
  montage $(ls warp*.png | sort -V) -background transparent -geometry 72x72+0+0 -tile 1 sheet.png
)

(
  cd public/img/bigs &&
  montage $(ls big*.png | sort -V) -background transparent -geometry 24x24+0+0 -tile 1 sheet.png
)

(
  cd public/img/mines &&
  montage $(ls mine*.png | sort -V) -background transparent -geometry 24x24+0+0 -tile 1 sheet.png
)

echo "Spritesheets created successfully!"