#!/bin/sh
# Runs once, on the first start of an empty data volume.
# Generates a large e-commerce dataset entirely inside Postgres (generate_series),
# so it is fast and needs no external files. Sizes are configurable via .env.
set -eu

CUSTOMERS="${SEED_CUSTOMERS:-300000}"
PRODUCTS="${SEED_PRODUCTS:-10000}"
ORDERS="${SEED_ORDERS:-2000000}"
ITEMS="${SEED_ITEMS_PER_ORDER:-3}"

echo "[seed] customers=$CUSTOMERS products=$PRODUCTS orders=$ORDERS items/order=$ITEMS"
START=$(date +%s)

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v customers="$CUSTOMERS" -v products="$PRODUCTS" -v orders="$ORDERS" -v items="$ITEMS" <<'SQL'
\timing on
SET client_min_messages = warning;
SET maintenance_work_mem = '256MB';
SELECT setseed(0.42);

CREATE TABLE customers (
  id          integer PRIMARY KEY,
  name        text        NOT NULL,
  email       text        NOT NULL UNIQUE,
  country     char(2)     NOT NULL,
  segment     text        NOT NULL,
  created_at  timestamptz NOT NULL
);

CREATE TABLE products (
  id        integer PRIMARY KEY,
  sku       text          NOT NULL,
  name      text          NOT NULL,
  category  text          NOT NULL,
  price     numeric(10,2) NOT NULL
);

CREATE TABLE orders (
  id           bigint PRIMARY KEY,
  customer_id  integer       NOT NULL REFERENCES customers (id),
  status       text          NOT NULL,
  created_at   timestamptz   NOT NULL,
  total        numeric(12,2) NOT NULL
);

CREATE TABLE order_items (
  order_id    bigint        NOT NULL,
  line_no     smallint      NOT NULL,
  product_id  integer       NOT NULL,
  quantity    integer       NOT NULL,
  unit_price  numeric(10,2) NOT NULL,
  PRIMARY KEY (order_id, line_no)
);

-- Use case 2 (Distributed Locks): a flash sale with very limited stock.
CREATE TABLE flash_sales (
  id          integer PRIMARY KEY,
  product_id  integer NOT NULL REFERENCES products (id),
  stock       integer NOT NULL,
  initial     integer NOT NULL
);

CREATE TABLE flash_sale_orders (
  id          bigserial PRIMARY KEY,
  sale_id     integer     NOT NULL REFERENCES flash_sales (id),
  instance    text        NOT NULL,
  mode        text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

\echo '[seed] customers'
INSERT INTO customers
SELECT g,
       (ARRAY['Jan','Sanne','Pieter','Fatima','Daan','Emma','Mohammed','Lotte','Sem','Julia','Noah','Tess'])[1 + (g % 12)]
         || ' ' ||
       (ARRAY['de Vries','Jansen','Bakker','Visser','Smit','Meijer','de Boer','Mulder','Bos','Vos','Peters','Hendriks'])[1 + ((g / 12) % 12)],
       'customer' || g || '@example.test',
       (ARRAY['NL','BE','DE','FR','GB','ES','IT','PL'])[1 + floor(random() * 8)::int],
       (ARRAY['consumer','consumer','consumer','small-business','enterprise'])[1 + floor(random() * 5)::int],
       now() - (random() * interval '5 years')
FROM generate_series(1, :customers) g;

\echo '[seed] products'
INSERT INTO products
SELECT g,
       'SKU-' || lpad(g::text, 6, '0'),
       (ARRAY['Ultra','Eco','Smart','Classic','Pro','Mini','Max','Flex'])[1 + (g % 8)] || ' ' ||
       (ARRAY['Widget','Lamp','Chair','Kettle','Headset','Backpack','Drill','Mug','Sneaker','Router'])[1 + ((g / 8) % 10)] || ' ' || g,
       (ARRAY['Electronics','Home','Garden','Sports','Toys','Books','Fashion','Beauty','Tools','Food'])[1 + (g % 10)],
       round((2 + random() * 498)::numeric, 2)
FROM generate_series(1, :products) g;

\echo '[seed] orders'
INSERT INTO orders
SELECT g,
       -- skewed: a few customers order a lot, which makes the leaderboard interesting
       1 + floor(power(random(), 1.6) * :customers)::int,
       (ARRAY['paid','paid','paid','shipped','shipped','delivered','delivered','delivered','cancelled','refunded'])[1 + floor(random() * 10)::int],
       now() - (random() * interval '730 days'),
       0
FROM generate_series(1, :orders) g;

\echo '[seed] order_items'
INSERT INTO order_items
SELECT o, l,
       1 + floor(random() * :products)::int,
       1 + floor(random() * 4)::int,
       round((2 + random() * 498)::numeric, 2)
FROM generate_series(1, :orders) o, generate_series(1, :items) l;

\echo '[seed] order totals'
UPDATE orders o SET total = s.total
FROM (SELECT order_id, sum(quantity * unit_price) AS total FROM order_items GROUP BY order_id) s
WHERE s.order_id = o.id;

\echo '[seed] flash sale'
INSERT INTO flash_sales VALUES (1, 42, 10, 10);

\echo '[seed] indexes'
CREATE INDEX orders_created_at_idx   ON orders (created_at DESC);
CREATE INDEX orders_customer_id_idx  ON orders (customer_id, created_at DESC);
CREATE INDEX order_items_product_idx ON order_items (product_id);

VACUUM ANALYZE;
SQL

echo "[seed] done in $(( $(date +%s) - START ))s"
