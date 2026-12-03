/**
 * Purpose: SPEC-37's HMRC staff register API. GET /api/hmrc/staff lists staff
 * (search, department and branch filters, paged; no sensitive numbers), GET
 * /api/hmrc/staff/:id one staff member (sensitive numbers masked unless the
 * caller holds "hmrc.sensitive"), GET /api/hmrc/filters the departments and
 * branches, and POST /api/hmrc/upload reads a PagarBook "Staff Details" Excel and
 * adds or updates staff by Staff ID ("hmrc.upload").
 */

import ExcelJS from "exceljs";
import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import type { Pool } from "pg";

import { requireAuth, requirePermission, requireSession } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { getStaff, listStaff, parseStaffSheet, staffDetailFor, staffFilterOptions, upsertStaff } from "../db/hmrc.ts";
import { isUuid } from "./request-parse.ts";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } });

function receiveFile(request: Request, response: Response, next: NextFunction): void {
  upload.single("file")(request, response, (error: unknown) => {
    if (error === undefined || error === null) {
      next();
      return;
    }
    const code = typeof error === "object" ? (error as { code?: string }).code : undefined;
    response.status(400).json({ error: code === "LIMIT_FILE_SIZE" ? "The file must be 10 MB or smaller" : "Upload one Excel file (.xlsx)" });
  });
}

/** Every row of the first sheet as text cells (column 1 first), header row included. */
async function sheetCells(buffer: Buffer): Promise<string[][] | undefined> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    return undefined;
  }
  const sheet = workbook.worksheets[0];
  if (sheet === undefined) return [];
  const width = sheet.columnCount;
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = [];
    for (let column = 1; column <= width; column += 1) {
      const value = row.getCell(column).value;
      cells.push(value instanceof Date ? value.toISOString().slice(0, 10) : String(row.getCell(column).text ?? ""));
    }
    rows.push(cells);
  });
  return rows;
}

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

export function createHmrcRouter(db: Database, pool: Pool): Router {
  const router = Router();
  const canView = [requireSession(pool), requirePermission("hmrc.view")];

  router.get("/hmrc/staff", ...canView, async (request: Request, response: Response) => {
    const page = Number(request.query["page"] ?? 1);
    const pageSize = Number(request.query["pageSize"] ?? PAGE_SIZE);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
      response.status(400).json({ error: `page must be 1 or more and pageSize 1-${MAX_PAGE_SIZE}` });
      return;
    }
    const filters = {
      q: text(request.query["q"]) ?? "",
      department: text(request.query["department"]) ?? "",
      branch: text(request.query["branch"]) ?? "",
    };
    const { rows, total } = await listStaff(db, filters, { limit: pageSize, offset: (page - 1) * pageSize });
    response.json({ rows, total, page, pageSize });
  });

  router.get("/hmrc/filters", ...canView, async (_request: Request, response: Response) => {
    response.json(await staffFilterOptions(db));
  });

  router.get("/hmrc/staff/:id", ...canView, async (request: Request, response: Response) => {
    const id = String(request.params["id"] ?? "");
    if (!isUuid(id)) {
      response.status(400).json({ error: "id must be a UUID" });
      return;
    }
    const staff = await getStaff(db, id);
    if (staff === undefined) {
      response.status(404).json({ error: "Staff member not found" });
      return;
    }
    response.json(staffDetailFor(requireAuth(request), staff));
  });

  router.post("/hmrc/upload", requireSession(pool), requirePermission("hmrc.upload"), receiveFile, async (request: Request, response: Response) => {
    const file = request.file;
    if (file === undefined || !file.originalname.toLowerCase().endsWith(".xlsx")) {
      response.status(400).json({ error: "Upload the PagarBook Staff Details Excel file (.xlsx)" });
      return;
    }
    const cells = await sheetCells(file.buffer);
    if (cells === undefined) {
      response.status(400).json({ error: "The file could not be read as an Excel (.xlsx) workbook" });
      return;
    }
    const { rows, errors } = parseStaffSheet(cells);
    if (rows.length === 0) {
      response.status(422).json({ error: errors[0]?.message ?? "The file has no staff rows", errors });
      return;
    }
    const { inserted, updated } = await upsertStaff(db, rows, requireAuth(request).userId);
    response.json({ inserted, updated, skipped: errors.length, errors });
  });

  return router;
}
