"use strict";

const { pool } = require("../config/db");

const InternshipModel = {
  /** One page of listings, plus paid and unpaid totals for the same search. */
  getPage: async ({ search, type, activeOnly, pageSize, offset }) => {
    const matches = `($1 = '' OR strpos(lower(company_name), lower($1)) > 0
                       OR strpos(lower(role), lower($1)) > 0 OR strpos(lower(location), lower($1)) > 0)
                     AND (is_active OR NOT $2::boolean)`;
    const read = activeOnly ? pool.read : pool.query; // mentors must see their own change at once
    const [page, totals] = await Promise.all([
      pool.query(
        `SELECT * FROM internships WHERE ${matches} AND ($3 = '' OR type = $3)
         ORDER BY created_at DESC, internship_id DESC LIMIT $4 OFFSET $5`,
        [search, activeOnly, type, pageSize, offset],
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE type = 'paid')::int AS paid,
                COUNT(*) FILTER (WHERE type = 'unpaid')::int AS unpaid,
                COUNT(*) FILTER (WHERE $3 = '' OR type = $3)::int AS total
         FROM internships WHERE ${matches}`,
        [search, activeOnly, type],
      ),
    ]);
    return { items: page.rows, ...totals.rows[0] };
  },

  getById: (id) =>
    pool.query(`SELECT * FROM internships WHERE internship_id = $1`, [id]),

  create: (data) =>
    pool.query(
      `INSERT INTO internships
         (company_name, role, location, type, stipend, duration, description, requirements, apply_contact, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        data.company_name,
        data.role,
        data.location,
        data.type, // "paid" | "unpaid"
        data.stipend || null,
        data.duration,
        data.description,
        data.requirements || null,
        data.apply_contact,
        true,
      ],
    ),

  update: (id, data) =>
    pool.query(
      `UPDATE internships
       SET company_name  = $1,
           role          = $2,
           location      = $3,
           type          = $4,
           stipend       = $5,
           duration      = $6,
           description   = $7,
           requirements  = $8,
           apply_contact = $9,
           is_active     = $10
       WHERE internship_id = $11
       RETURNING *`,
      [
        data.company_name,
        data.role,
        data.location,
        data.type,
        data.stipend || null,
        data.duration,
        data.description,
        data.requirements || null,
        data.apply_contact,
        data.is_active !== false,
        id,
      ],
    ),

  remove: (id) =>
    pool.query(`DELETE FROM internships WHERE internship_id = $1`, [id]),
};

module.exports = InternshipModel;
