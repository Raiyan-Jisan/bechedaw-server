import { env } from "../../config/env.js";

export function isValidImage(buffer) {
  if (!buffer || buffer.length < 12) return false;
  const header = buffer.subarray(0, 12);
  return (
    header.subarray(0, 3).toString("hex") === "ffd8ff" ||
    header.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ||
    header.subarray(0, 4).toString("ascii") === "GIF8" ||
    (header.subarray(0, 4).toString("ascii") === "RIFF" &&
      header.subarray(8, 12).toString("ascii") === "WEBP")
  );
}

export async function uploadImageToImgBB(buffer) {
  if (!env.imgbbApiKey) {
    const error = new Error("Image upload is not configured (IMGBB_API_KEY)");
    error.statusCode = 503;
    throw error;
  }

  const body = new URLSearchParams({ image: buffer.toString("base64") });
  let response;
  try {
    response = await fetch(
      `https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.imgbbApiKey)}`,
      { method: "POST", body },
    );
  } catch {
    const error = new Error("Image hosting is unavailable");
    error.statusCode = 502;
    throw error;
  }

  let data;
  try {
    data = await response.json();
  } catch {
    const error = new Error("Image hosting returned an invalid response");
    error.statusCode = 502;
    throw error;
  }

  const url = data?.data?.display_url || data?.data?.url;
  if (!response.ok || !data?.success || typeof url !== "string") {
    const error = new Error("Image hosting failed. Please try again.");
    error.statusCode = 502;
    throw error;
  }
  return url;
}
