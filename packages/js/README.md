# choplib (JavaScript)

```bash
npm install choplib
```

```js
import { search, get, allFoods } from "choplib";

search("ama");                                 // [{ slug: "amala", name: "Amala", ... }]
search("soup", { country: "GH", limit: 5 });
get("waakye").images[0]?.urls.thumb;
```

Data is bundled as a plain ES module. No network calls, no dependencies, no install scripts.

Data is CC0. Images are CC0 or public domain. Code is MIT.
Contribute dishes and photos at https://github.com/TalvaneHQ/choplib.
