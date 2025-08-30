import os
import shutil
from PIL import Image
size = 24

def resize_laser_files(source_dir, target_dir):
    if os.path.exists(target_dir):
        shutil.rmtree(target_dir)

    os.makedirs(target_dir)

    for filename in os.listdir(source_dir):
        if filename.startswith("laser"):
            source_path = os.path.join(source_dir, filename)
            target_path = os.path.join(target_dir, filename)

            try:
                with Image.open(source_path) as img:
                    img.thumbnail((size, size), Image.Resampling.LANCZOS)
                    img.save(target_path)
                print(f"Resized: {filename}")
            except Exception as e:
                print(f"Error processing {filename}: {e}")

# Usage
source_dir = "lasers_source"
target_dir = "public/img/lasers"

resize_laser_files(source_dir, target_dir)