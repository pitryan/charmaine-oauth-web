import assert from "node:assert/strict";
import { finishCleanup } from "./cleanup.ts";

Deno.test("SQL and Auth failures do not skip remaining cleanup; errors are sanitized", async () => {
  const attempted: string[] = [];
  let reported = false;
  const labels = [
    "bindings",
    "fixture",
    "client 1",
    "client 2",
    "account 1",
    "account 2",
  ];
  await assert.rejects(() =>
    finishCleanup(
      labels.map((label) => ({
        label,
        run: async () => {
          await Promise.resolve();
          attempted.push(label);
          if (
            ["bindings", "fixture", "client 1", "account 1"].includes(label)
          ) {
            throw new Error("SECRET response body must never escape");
          }
        },
      })),
      () => {
        reported = true;
      },
    ), (error: unknown) => {
    assert.equal(
      (error as Error).message,
      "Staging cleanup incomplete: bindings, fixture, client 1, account 1",
    );
    return true;
  });
  assert.deepEqual(attempted, labels);
  assert.equal(reported, false);
});

Deno.test("success is reported only after the final cleanup resolves", async () => {
  const order: string[] = [];
  await finishCleanup([{
    label: "client",
    run: async () => {
      await Promise.resolve();
      await Promise.resolve();
      order.push("deleted");
    },
  }], () => {
    order.push("PASS");
  });
  assert.deepEqual(order, ["deleted", "PASS"]);
});

Deno.test("cleanup after smoke failure does not report PASS or swallow original failure", async () => {
  let cleaned = false;
  const original = new Error("smoke assertion failed");
  await assert.rejects(async () => {
    try {
      throw original;
    } finally {
      await finishCleanup([{
        label: "account",
        run: async () => {
          await Promise.resolve();
          cleaned = true;
        },
      }]);
    }
  }, (error) => error === original);
  assert.equal(cleaned, true);
});

Deno.test("empty cleanup succeeds without inventing work", async () => {
  let reports = 0;
  await finishCleanup([], () => {
    reports++;
  });
  assert.equal(reports, 1);
});
