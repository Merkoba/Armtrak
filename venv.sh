#!/usr/bin/env bash
rm -R venv
python -m venv venv
venv/bin/pip install -r requirements.txt