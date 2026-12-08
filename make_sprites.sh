#!/usr/bin/env bash

venv/bin/python copy_source.py &&

(
  cd public/img/ships &&
  montage $(ls ship*.png | sort -V) -background transparent -geometry 96x96+0+0 -tile 6 sheet.png
) &&

(
  cd public/img/lasers &&
  montage $(ls laser*.png | sort -V) -background transparent -geometry 96x96+0+0 -tile 1 sheet.png
)

(
  cd public/img/charges &&
  montage $(ls charge*.png | sort -V) -background transparent -geometry 96x96+0+0 -tile 1 sheet.png
)

(
  cd public/img/warps &&
  montage $(ls warp*.png | sort -V) -background transparent -geometry 256x256+0+0 -tile 1 sheet.png
)

(
  cd public/img/bigs &&
  montage $(ls big*.png | sort -V) -background transparent -geometry 96x96+0+0 -tile 1 sheet.png
)

(
  cd public/img/mines &&
  montage $(ls mine*.png | sort -V) -background transparent -geometry 96x96+0+0 -tile 1 sheet.png
)

(
  cd public/img/explosions &&
  montage $(ls explosion*.png | sort -V) -background transparent -geometry 192x192+0+0 -tile 9 sheet.png
)

echo "Spritesheets created successfully!"