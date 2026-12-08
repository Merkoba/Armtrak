import os
import shutil
from PIL import Image
size = 24

# Vector-drawn sprites are kept at high resolution (matches sprite_size in vars.json)
sizes = {"ship": 96, "laser": 96, "charge": 96, "big": 96, "mine": 96, "warp": 256, "explosion": 192, "zone": 768}

def copy_files(thing, prefix=None):
    source_dir = f"sources/{thing}s"
    target_dir = f"public/img/{thing}s"

    if os.path.exists(target_dir):
        shutil.rmtree(target_dir)

    os.makedirs(target_dir)

    for filename in os.listdir(source_dir):
        if filename.startswith(prefix or thing):
            source_path = os.path.join(source_dir, filename)
            target_path = os.path.join(target_dir, filename)

            try:
                with Image.open(source_path) as img:
                    thing_size = sizes.get(thing, size)
                    img.thumbnail((thing_size, thing_size), Image.Resampling.LANCZOS)
                    img.save(target_path)

                print(f"Resized: {filename}")
            except Exception as e:
                print(f"Error processing {filename}: {e}")


copy_files("ship")
copy_files("laser")
copy_files("charge")
copy_files("warp")
copy_files("big")
copy_files("mine")
copy_files("explosion")
copy_files("zone", prefix="safe_zone")