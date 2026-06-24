import express from "express";
import path, { parse } from "node:path";
import { neon } from "@neondatabase/serverless";
import "dotenv/config";

//Data: Write a small script that creates 200,000 products, each with a name, category, a price, a unique id, updated_at, created_at time.
//Initialize the Neon client using your connection string
const sql = neon(process.env.DATABASE_URL);

class Product {
  constructor(category, price) {
    this.name = this.generateProductName();
    this.category = category;
    this.image = null;
    this.price = price;
    this.productid = crypto.randomUUID();
    // store ISO 8601 formatted date strings
    this.created_at = new Date(Date.now() - Math.random() * 365 * 24 * 60 * 60 * 1000).toISOString();
    this.updated_at = new Date(new Date(Date.now() * 1.01)).toISOString();
  }

  async initImage() {
    this.image = await this.generateImage();
  }

  generateProductName() {
    const adjectives = [
      "Premium",
      "Deluxe",
      "Classic",
      "Modern",
      "Elegant",
      "Smart",
      "Ultra",
    ];
    const nouns = [
      "Widget",
      "Gadget",
      "Device",
      "Tool",
      "Accessory",
      "Gear",
      "Pro",
    ];
    const adjective = adjectives[Math.floor(Math.random() * adjectives.length)];
    const noun = nouns[Math.floor(Math.random() * nouns.length)];
    return `${adjective} ${noun}`;
  }

  async generateImage() {
    try {
      const response = await fetch(
        "https://random.danielpetrica.com/api/random",
        {
          method: "GET",
        },
      );
      const json = response;
      return json.url;
    } catch (error) {
      console.error("Error during image fetch for product:", error.message);
    }
  }
}

async function generate_and_store_ProductData(no_of_product) {
  let objects = [];
  let category = ["A", "B", "C", "D", "E"];
  for (let i = 0; i < no_of_product; i++) {
    const product = new Product(
      category[Math.floor(Math.random() * category.length)],
      Math.floor(Math.random() * 500),
    );
    objects.push(product);
  }
  // await Promise.all(objects.map((obj) => obj.initImage()));

  let products = objects.map((object) => [
    object.productid,
    object.name,
    object.image,
    object.created_at,
    object.updated_at,
    object.price,
    object.category,
  ]);
  objects = [];
  console.log("round");
  try {
    console.log("Saving data");
    const flattenedValues = products.flat();
    const placeholders = products
      .map(
        (_, rowIndex) =>
          `(${products[rowIndex]
            .map((__, colIndex) => `$${rowIndex * 7 + colIndex + 1}`)
            .join(", ")})`,
      )
      .join(", ");

    const result = await sql.query(
      `INSERT INTO products (productid, productname, productimage, created_at, updated_at, price, category)
       VALUES ${placeholders}
       RETURNING id, productid;`,
      flattenedValues,
    );

    console.log(`Inserted ${result.length} rows.`);
    // console.table(result);
  } catch (error) {
    console.error("Error during insert:", error.message);
  }
}

// for(let i=0;i<200;i++){
//   generate_and_store_ProductData(1000);
// }

//Done-=======================================================

// The task
// Build a small backend that lets someone browse ~200,000 products (newest first), filter by category, and paginate through them.
// Pagination should be fast.
// Show the correct data while data is changing. If 50 new products are added/updated while someone is browsing, they must not see the same product twice or miss one.

//My strategy: Fetching 200,000 product on first time is stressfull on User, render next + load next two-three page data in advance

const app = express();
app.use(express.json());
app.get("/", (_req, res) => {
  res.sendFile(path.join(process.cwd(), "index.html"));
});

app.get("/api/search", (req, res) => {
  const { product } = req.body;
});
app.get("/api/products", async (req, res) => {
  const { lastpointer, category, limit = 50 } = req.query;
  
  let parsedLastPointer = null;
  if (lastpointer) {
    try {
      parsedLastPointer = typeof lastpointer === 'string' ? JSON.parse(lastpointer) : lastpointer;
    } catch (error) {
      // If it's not JSON, treat it as an ISO timestamp string
      parsedLastPointer = { created_at: lastpointer, id: null };
    }
  }

  // If parsing produced a primitive string, convert to object
  if (parsedLastPointer && typeof parsedLastPointer === 'string') {
    parsedLastPointer = { created_at: parsedLastPointer, id: null };
  }

  // Normalize object shape
  if (parsedLastPointer && typeof parsedLastPointer === 'object') {
    parsedLastPointer = {
      created_at: parsedLastPointer.created_at ?? null,
      id: parsedLastPointer.id ?? parsedLastPointer.productid ?? null,
    };
  }

  const products = await getProductsFromDB({
    lastpointer: parsedLastPointer,
    category,
    limit: Number(limit),
  });
  res.json(products);
});

//Gets the data from Database===============================
async function getProductsFromDB({
  lastpointer,
  category,
  limit = 50,
} = {}) {
  try {
    const values = [];
    const conditions = [];
    if (category) {
      conditions.push(`category = $${values.length + 1}`);
      values.push(category);
    }

    if (lastpointer && lastpointer.created_at) {
      if (lastpointer.id) {
        // When we have both created_at and id, use a compound comparison to avoid duplicates
        conditions.push(
          `(created_at < $${values.length + 1} OR (created_at = $${values.length + 1} AND id < $${values.length + 2}))`,
        );
        values.push(lastpointer.created_at, lastpointer.id);
      } else {
        // Only created_at available: return rows strictly older than the pointer
        conditions.push(`created_at < $${values.length + 1}`);
        values.push(lastpointer.created_at);
      }
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    values.push(limit);

    const query = `
      SELECT id, productid, productname, productimage, created_at, updated_at, price, category
      FROM products
      ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT $${values.length}
    `;

    let products =  await sql.query(query, values);
    return products
  } catch (error) {
    console.error("Error fetching products:", error.message);
    return [];
  }
}

app.listen(3000, () => {
  console.log(`Server running on http://localhost:${3000}`);
});
