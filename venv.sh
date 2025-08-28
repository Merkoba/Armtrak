#!/bin/fish

# Create a virtual environment directory
if not test -d venv
    python3 -m venv venv
end

# Activate the virtual environment
source venv/bin/activate.fish

# Install requirements from requirements.txt
if test -f requirements.txt
    pip install -r requirements.txt
else
    echo "requirements.txt not found."
end
