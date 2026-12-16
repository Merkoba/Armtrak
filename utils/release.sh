#!/usr/bin/env bash

# Tag and Release Script
# Creates a git tag and GitHub release in one go
# Usage: ./tag_and_release.sh [release_notes]

set -e

echo "🏷️  Creating git tag..."

# Get the number of commits
commit_count=$(git rev-list --count HEAD)

# Create a tag with the commit count
git tag "$commit_count"

# Push the tag to the remote repository
git push origin "$commit_count"

echo "✅ Tag $commit_count created and pushed"

echo "🚀 Creating GitHub release..."

# Read version from package.json (the single source of truth, vars.json has none)
version=$(grep -m1 -o '"version": *"[^"]*"' package.json | cut -d'"' -f4)

# Format the release name using that version
release_name="v${version}"

# Use custom release notes if provided, otherwise use default
if [ -n "$1" ]; then
    release_notes="$1"
else
    release_notes="Release $release_name"
fi

# Check if gh CLI is installed
if ! command -v gh &> /dev/null; then
    echo "Error: GitHub CLI (gh) is not installed."
    echo "Please install it from: https://cli.github.com/"
    echo "You can still create the release manually on GitHub using tag: $commit_count"
    exit 1
fi

# Check if we're authenticated with GitHub
if ! gh auth status &> /dev/null; then
    echo "Error: Not authenticated with GitHub CLI."
    echo "Please run: gh auth login"
    echo "You can still create the release manually on GitHub using tag: $commit_count"
    exit 1
fi

# Create the GitHub release
gh release create "$commit_count" \
    --title "$release_name" \
    --notes "$release_notes" \
    --latest

echo "✅ GitHub release $release_name created successfully!"
echo "🔗 View at: https://github.com/$(gh repo view --json owner,name -q '.owner.login + "/" + .name')/releases/tag/$commit_count"
