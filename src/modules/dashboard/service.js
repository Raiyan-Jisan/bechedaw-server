import { collectionNames } from "./model.js";
import { getUserFilter } from "../users/service.js";

const MONTHS_TO_SHOW = 6;

function monthStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function monthKeys(now = new Date()) {
  const first = monthStart(now);
  return Array.from({ length: MONTHS_TO_SHOW }, (_, index) => {
    const date = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - MONTHS_TO_SHOW + index + 1, 1));
    return date.toISOString().slice(0, 7);
  });
}

function fillMonths(rows, { countKey = "count", amountKey = "" } = {}) {
  const byMonth = new Map(rows.map((row) => [row._id, row]));
  return monthKeys().map((month) => {
    const row = byMonth.get(month) || {};
    return {
      month,
      count: row[countKey] || 0,
      ...(amountKey ? { amountBdt: row[amountKey] || 0 } : {}),
      ...(row.approved !== undefined ? { approved: row.approved } : {}),
      ...(row.rejected !== undefined ? { rejected: row.rejected } : {}),
    };
  });
}

async function firstAggregate(collection, pipeline) {
  const [result] = await collection.aggregate(pipeline).toArray();
  return result || {};
}

async function groupedAggregate(collection, pipeline) {
  return collection.aggregate(pipeline).toArray();
}

function monthlyPipeline(match, dateField, amountField = "") {
  const group = {
    _id: {
      $dateToString: {
        format: "%Y-%m",
        date: `$${dateField}`,
        timezone: "UTC",
      },
    },
    count: { $sum: 1 },
  };
  if (amountField) group.amountBdt = { $sum: `$${amountField}` };
  return [
    { $match: { ...match, [dateField]: { $gte: monthStart(new Date(Date.now() - MONTHS_TO_SHOW * 32 * 24 * 60 * 60 * 1000)) } } },
    { $group: group },
    { $sort: { _id: 1 } },
  ];
}

export function normalizeSellerStatusTotals(row = {}) {
  return {
    sellers: row.sellers || 0,
    pendingSellers: row.pendingSellers || 0,
    approvedSellers: row.approvedSellers || 0,
  };
}

export async function getAdminDashboardStats(db) {
  const users = db.collection(collectionNames.users);
  const listings = db.collection(collectionNames.listings);
  const orders = db.collection(collectionNames.orders);
  const payments = db.collection(collectionNames.payments);
  const applications = db.collection(collectionNames.sellerApplications);

  const [
    userTotals,
    listingTotals,
    orderTotals,
    paidTotals,
    listingStatuses,
    popularCategories,
    monthlyRevenue,
    monthlyOrders,
    monthlyListings,
    applicationStatuses,
    applicationTrends,
  ] = await Promise.all([
    firstAggregate(users, [{
      $group: {
        _id: null,
        total: { $sum: 1 },
        buyers: { $sum: { $cond: [{ $eq: ["$role", "user"] }, 1, 0] } },
        sellers: { $sum: { $cond: [{ $eq: ["$role", "seller"] }, 1, 0] } },
        pendingSellers: { $sum: { $cond: [{ $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "pending"] }] }, 1, 0] } },
        approvedSellers: { $sum: { $cond: [{ $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "approved"] }] }, 1, 0] } },
        banned: { $sum: { $cond: [{ $eq: ["$isBanned", true] }, 1, 0] } },
      },
    }]),
    firstAggregate(listings, [{ $group: { _id: null, total: { $sum: 1 } } }]),
    firstAggregate(orders, [{ $group: { _id: null, total: { $sum: 1 } } }]),
    firstAggregate(payments, [
      { $match: { status: "paid" } },
      { $group: { _id: null, revenueBdt: { $sum: "$amountBdt" }, paidTransactions: { $sum: 1 } } },
    ]),
    groupedAggregate(listings, [
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    groupedAggregate(listings, [
      { $match: { status: { $in: ["approved", "active"] }, isRemoved: { $ne: true }, isDeleted: { $ne: true } } },
      { $lookup: { from: "categories", localField: "categorySlug", foreignField: "slug", as: "category" } },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      { $group: { _id: "$categorySlug", name: { $first: { $ifNull: ["$category.name", "Other"] } }, listings: { $sum: 1 } } },
      { $sort: { listings: -1, name: 1 } },
      { $limit: 5 },
    ]),
    groupedAggregate(payments, monthlyPipeline({ status: "paid" }, "createdAt", "amountBdt")),
    groupedAggregate(orders, monthlyPipeline({}, "createdAt")),
    groupedAggregate(listings, monthlyPipeline({}, "createdAt")),
    groupedAggregate(applications, [
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    groupedAggregate(applications, [
      { $match: { status: { $in: ["approved", "rejected"] }, reviewedAt: { $type: "date" } } },
      { $group: {
        _id: { $dateToString: { format: "%Y-%m", date: "$reviewedAt", timezone: "UTC" } },
        approved: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
        rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
        count: { $sum: 1 },
      } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  const applicationCounts = Object.fromEntries(applicationStatuses.map((row) => [row._id, row.count]));
  const applicationTrend = new Map(applicationTrends.map((row) => [row._id, row]));
  const sellerStatusTotals = normalizeSellerStatusTotals(userTotals);

  return {
    totals: {
      users: userTotals.total || 0,
      buyers: userTotals.buyers || 0,
      ...sellerStatusTotals,
      bannedUsers: userTotals.banned || 0,
      listings: listingTotals.total || 0,
      orders: orderTotals.total || 0,
      revenueBdt: paidTotals.revenueBdt || 0,
      paidTransactions: paidTotals.paidTransactions || 0,
    },
    listingStatuses: listingStatuses.map((row) => ({ status: row._id || "unknown", count: row.count })),
    popularCategories,
    monthlyRevenue: fillMonths(monthlyRevenue, { amountKey: "amountBdt" }),
    monthlyOrders: fillMonths(monthlyOrders),
    monthlyListings: fillMonths(monthlyListings),
    sellerApplications: {
      counts: applicationCounts,
      trends: monthKeys().map((month) => {
        const row = applicationTrend.get(month) || {};
        return { month, approved: row.approved || 0, rejected: row.rejected || 0 };
      }),
    },
  };
}

export async function getSellerDashboardStats(db, sellerId) {
  const listings = db.collection(collectionNames.listings);
  const orders = db.collection(collectionNames.orders);
  const [listingTotals, orderTotals, monthlySales, recentOrders] = await Promise.all([
    firstAggregate(listings, [
      { $match: { sellerId } },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        active: { $sum: { $cond: [{ $in: ["$status", ["approved", "active"]] }, 1, 0] } },
        pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
        sold: { $sum: { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] } },
      } },
    ]),
    firstAggregate(orders, [
      { $match: { sellerId } },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        revenueBdt: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$priceBdt", 0] } },
        paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
        pendingShipments: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "confirmed"] }, { $eq: ["$paymentStatus", "paid"] }] }, 1, 0] } },
      } },
    ]),
    groupedAggregate(orders, monthlyPipeline({ sellerId, paymentStatus: "paid" }, "paidAt", "priceBdt")),
    groupedAggregate(orders, [
      { $match: { sellerId } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 5 },
      { $project: { listingTitle: 1, listingImage: 1, priceBdt: 1, status: 1, paymentStatus: 1, createdAt: 1 } },
    ]),
  ]);
  return {
    totals: {
      listings: listingTotals.total || 0,
      activeListings: listingTotals.active || 0,
      pendingListings: listingTotals.pending || 0,
      soldListings: listingTotals.sold || 0,
      orders: orderTotals.total || 0,
      paidOrders: orderTotals.paidOrders || 0,
      revenueBdt: orderTotals.revenueBdt || 0,
      pendingShipments: orderTotals.pendingShipments || 0,
    },
    monthlySales: fillMonths(monthlySales, { amountKey: "amountBdt" }),
    recentOrders,
  };
}

export async function getBuyerDashboardStats(db, buyerId) {
  const orders = db.collection(collectionNames.orders);
  const users = db.collection(collectionNames.users);
  const reviews = db.collection(collectionNames.reviews);
  const userFilter = getUserFilter(buyerId);
  const [orderTotals, wishlistTotals, monthlyOrders, recentOrders, recentReviews] = await Promise.all([
    firstAggregate(orders, [
      { $match: { buyerId } },
      { $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
        spentBdt: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$priceBdt", 0] } },
      } },
    ]),
    firstAggregate(users, [
      { $match: userFilter },
      { $project: { count: { $size: { $ifNull: ["$wishlist", []] } } } },
      { $limit: 1 },
    ]),
    groupedAggregate(orders, monthlyPipeline({ buyerId, paymentStatus: "paid" }, "paidAt", "priceBdt")),
    groupedAggregate(orders, [
      { $match: { buyerId } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 5 },
      { $project: { listingTitle: 1, listingImage: 1, priceBdt: 1, status: 1, paymentStatus: 1, createdAt: 1 } },
    ]),
    groupedAggregate(reviews, [
      { $match: { buyerId } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 5 },
      { $project: { listingTitle: 1, rating: 1, comment: 1, createdAt: 1 } },
    ]),
  ]);
  return {
    totals: {
      orders: orderTotals.totalOrders || 0,
      paidOrders: orderTotals.paidOrders || 0,
      spentBdt: orderTotals.spentBdt || 0,
      wishlistCount: wishlistTotals.count || 0,
    },
    monthlyPurchases: fillMonths(monthlyOrders, { amountKey: "amountBdt" }),
    recentOrders,
    recentReviews,
  };
}
