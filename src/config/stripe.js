import Stripe from "stripe";
import { env } from "./env.js";

let stripeClient = null;

export function getStripe() {
  if (!env.stripeSecretKey) return null;
  if (!stripeClient) stripeClient = new Stripe(env.stripeSecretKey);
  return stripeClient;
}
