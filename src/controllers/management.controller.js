import * as s from "../services/management.service.js";
export const categories = async (req, res) =>
  res.json({ data: await s.categories(req.input.query) });
export const rootCategories = async (req, res) =>
  res.json({ data: await s.rootCategories() });
export const createCategory = async (req, res) =>
  res
    .status(201)
    .json({ data: await s.saveCategory(req.user, null, req.input.body) });
export const updateCategory = async (req, res) =>
  res.json({
    data: await s.saveCategory(req.user, req.params.id, req.input.body),
  });
export const reorderCategories = async (req, res) =>
  res.json({ data: await s.reorderCategories(req.user, req.input.body.ids) });
export const deleteCategory = async (req, res) => {
  const reassignTo =
    req.input?.query?.reassignTo ||
    req.query?.reassignTo ||
    req.body?.reassignTo;
  await s.deleteCategory(req.user, req.params.id, reassignTo);
  res.status(204).end();
};
export const coupons = async (req, res) =>
  res.json({ data: await s.coupons(req.input.query) });
export const createCoupon = async (req, res) =>
  res
    .status(201)
    .json({ data: await s.saveCoupon(req.user, null, req.input.body) });
export const updateCoupon = async (req, res) =>
  res.json({
    data: await s.saveCoupon(req.user, req.params.id, req.input.body),
  });
export const deleteCoupon = async (req, res) => {
  await s.deleteCoupon(req.user, req.params.id);
  res.status(204).end();
};
export const brands = async (req, res) =>
  res.json({ data: await s.brands(req.input.query) });
export const createBrand = async (req, res) =>
  res
    .status(201)
    .json({ data: await s.saveBrand(req.user, null, req.input.body) });
export const updateBrand = async (req, res) =>
  res.json({
    data: await s.saveBrand(req.user, req.params.id, req.input.body),
  });
export const deleteBrand = async (req, res) => {
  await s.deleteBrand(req.user, req.params.id);
  res.status(204).end();
};
