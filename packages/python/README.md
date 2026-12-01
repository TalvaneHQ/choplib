# choplib (Python)

```bash
pip install choplib
```

```python
import choplib

choplib.search("ama")              # [Food(name='Amala', ...)]
choplib.search("koose")            # [Food(name='Akara', ...)]  matches other names too
choplib.search("soup", country="GH")
food = choplib.get("amala")
food.image.thumb if food.image else None
```

The data is bundled. No network calls, no runtime dependencies.

Data is CC0. Images are CC0 or public domain. Code is MIT.
See https://github.com/TalvaneHQ/choplib to contribute dishes and photos.
