#!/usr/bin/env bash

# GitHub Release Script
# Creates a GitHub release using the current tag number
# Usage: ./release.sh [release_notes]

set -e

# Check if gh CLI is installed
if ! command -v gh &> /dev/null; then
    echo "Error: GitHub CLI (gh) is not installed."
    echo "Please install it from: https://cli.github.com/"
    exit 1
fi

# Check if we're authenticated with GitHub
if ! gh auth status &> /dev/null; then
    echo "Error: Not authenticated with GitHub CLI."
    echo "Please run: gh auth login"
    exit 1
fi

# Get the current commit count (tag number)
tag_number=$(git rev-list --count HEAD)

if [ -z "$tag_number" ]; then
    echo "Error: Could not determine tag number"
    exit 1
fi

# Format the release name
release_name="v${tag_number}"

# Use custom release notes if provided, otherwise use default
if [ -n "$1" ]; then
    release_notes="$1"
else
    release_notes="Release $release_name"
fi

echo "Creating GitHub release: $release_name"

# Check if tag exists locally
if ! git rev-parse "$tag_number" >/dev/null 2>&1; then
    echo "Warning: Tag $tag_number doesn't exist locally."
    echo "Creating tag..."
    git tag "$tag_number"
    git push origin "$tag_number"
fi

# Check if release already exists
if gh release view "$tag_number" &> /dev/null; then
    echo "Error: Release $tag_number already exists!"
    echo "🔗 View at: https://github.com/$(gh repo view --json owner,name -q '.owner.login + "/" + .name')/releases/tag/$tag_number"
    exit 1
fi

# Create the GitHub release
gh release create "$tag_number" \
    --title "$release_name" \
    --notes "$release_notes" \
    --latest

echo "✅ GitHub release $release_name created successfully!"
echo "🔗 View at: https://github.com/$(gh repo view --json owner,name -q '.owner.login + "/" + .name')/releases/tag/$tag_number"
