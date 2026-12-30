import "dotenv/config";
import { closeDB, connectDB } from "./src/config/db.js";

const categories = [
  { name: "Electronics", slug: "electronics", description: "Phones, computers, and everyday tech." },
  { name: "Home & Living", slug: "home-living", description: "Furniture and useful pieces for your home." },
  { name: "Fashion", slug: "fashion", description: "Clothing, bags, shoes, and accessories." },
  { name: "Books & Stationery", slug: "books-stationery", description: "Books, study supplies, and creative tools." },
  { name: "Vehicles", slug: "vehicles", description: "Cars, motorcycles, bicycles, and parts." },
  { name: "Sports & Outdoors", slug: "sports-outdoors", description: "Gear for exercise, play, and adventure." },
  { name: "Beauty & Personal Care", slug: "beauty-personal-care", description: "Trusted personal care and beauty essentials." },
  { name: "Baby & Kids", slug: "baby-kids", description: "Clothing, toys, and essentials for little ones." },
];

const sellers = [
  {
    name: "Ayesha Rahman",
    email: "ayesha.rahman@bechedaw.demo",
    businessName: "Ayesha's Home Finds",
    businessDescription: "Thoughtfully selected home and lifestyle goods.",
    phone: "+880 1712-345678",
    address: "Dhanmondi, Dhaka",
    profileImage: "https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&w=400&q=80",
  },
  {
    name: "Imran Hossain",
    email: "imran.hossain@bechedaw.demo",
    businessName: "Dhaka Tech Corner",
    businessDescription: "Pre-owned electronics checked before listing.",
    phone: "+880 1812-456789",
    address: "Bashundhara, Dhaka",
    profileImage: "https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=400&q=80",
  },
  {
    name: "Nusrat Jahan",
    email: "nusrat.jahan@bechedaw.demo",
    businessName: "Nusrat's Edit",
    businessDescription: "Everyday fashion and useful finds.",
    phone: "+880 1912-567890",
    address: "Panchlaish, Chattogram",
    profileImage: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=400&q=80",
  },
];

const listings = [
  {
    title: "Samsung Galaxy S23, 256GB",
    description: "Clean, carefully used Galaxy S23 with 256GB storage, original box, and a clear display. Meet-up available in Dhaka.",
    price: 52000,
    categorySlug: "electronics",
    condition: "like-new",
    location: "Bashundhara, Dhaka",
    image: "https://images.unsplash.com/photo-1678911820864-e2c567c655d7?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[1].email,
  },
  {
    title: "Solid teak reading desk",
    description: "Sturdy compact teak desk with two drawers, ideal for a study corner or home office. Minor signs of use.",
    price: 14500,
    categorySlug: "home-living",
    condition: "used",
    location: "Dhanmondi, Dhaka",
    image: "https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[0].email,
  },
  {
    title: "Canon EOS 200D II with 18-55mm lens",
    description: "Entry-level DSLR in excellent working condition. Includes battery, charger, strap, and a 32GB memory card.",
    price: 46500,
    categorySlug: "electronics",
    condition: "like-new",
    location: "Gulshan, Dhaka",
    image: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[1].email,
  },
  {
    title: "Handwoven cotton saree",
    description: "Lightweight handwoven cotton saree in indigo and cream, with a matching blouse piece. Worn once.",
    price: 3200,
    categorySlug: "fashion",
    condition: "like-new",
    location: "Panchlaish, Chattogram",
    image: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[2].email,
  },
  {
    title: "Oxford English Dictionary, 3rd edition",
    description: "Hardcover reference edition in very good condition. All pages are clean and intact.",
    price: 1800,
    categorySlug: "books-stationery",
    condition: "used",
    location: "Uttara, Dhaka",
    image: "https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[0].email,
  },
  {
    title: "Yamaha FZ-S FI V3, 2021",
    description: "Well-maintained, single-owner motorcycle with current registration and service records. Inspection welcome.",
    price: 218000,
    categorySlug: "vehicles",
    condition: "used",
    location: "Nasirabad, Chattogram",
    image: "https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[1].email,
  },
  {
    title: "Decathlon Riverside 500 bicycle",
    description: "Comfortable hybrid bicycle with 9-speed gearing, recently serviced and ready to ride.",
    price: 18500,
    categorySlug: "sports-outdoors",
    condition: "used",
    location: "Mirpur 10, Dhaka",
    image: "https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[2].email,
  },
  {
    title: "Dyson Supersonic hair dryer",
    description: "Authentic Supersonic hair dryer with diffuser and presentation case. Used lightly and works perfectly.",
    price: 38500,
    categorySlug: "beauty-personal-care",
    condition: "like-new",
    location: "Banani, Dhaka",
    image: "https://images.unsplash.com/photo-1522338242992-e1a54906a8da?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[0].email,
  },
  {
    title: "LEGO City passenger train set",
    description: "Complete passenger train set with track, remote, and instructions. Bricks sorted and gently used.",
    price: 9500,
    categorySlug: "baby-kids",
    condition: "used",
    location: "Agrabad, Chattogram",
    image: "https://images.unsplash.com/photo-1560961911-ba7ef651a56c?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[2].email,
  },
  {
    title: "Apple MacBook Air M1, 8GB / 256GB",
    description: "Fast, reliable M1 MacBook Air with healthy battery, original charger, and no display marks.",
    price: 74500,
    categorySlug: "electronics",
    condition: "used",
    location: "Mohammadpur, Dhaka",
    image: "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[1].email,
  },
  {
    title: "Four-seat oak dining table",
    description: "Solid oak dining table with a warm natural finish. Seats four comfortably; chairs available separately.",
    price: 27000,
    categorySlug: "home-living",
    condition: "used",
    location: "Khulshi, Chattogram",
    image: "https://images.unsplash.com/photo-1617806118233-18e1de247200?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[0].email,
  },
  {
    title: "Classic leather crossbody bag",
    description: "Genuine leather crossbody bag with adjustable strap and secure inner pocket. Carefully maintained.",
    price: 4200,
    categorySlug: "fashion",
    condition: "like-new",
    location: "Banani, Dhaka",
    image: "https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[2].email,
  },
  {
    title: "Nikon Z50 mirrorless camera kit",
    description: "Nikon Z50 body with 16-50mm lens, two batteries, and a padded camera bag. Sensor is clean.",
    price: 82000,
    categorySlug: "electronics",
    condition: "like-new",
    location: "Dhanmondi, Dhaka",
    image: "https://images.unsplash.com/photo-1502920917128-1aa500764cbd?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[1].email,
  },
  {
    title: "Bangla Academy complete poetry collection",
    description: "A curated set of twelve Bangla poetry books with intact covers and clean pages. Great for a home library.",
    price: 2600,
    categorySlug: "books-stationery",
    condition: "used",
    location: "Zindabazar, Sylhet",
    image: "https://images.unsplash.com/photo-1519682337058-a94d519337bc?auto=format&fit=crop&w=1200&q=85",
    sellerEmail: sellers[0].email,
  },
];

async function seed() {
  const db = await connectDB();
  const users = db.collection("users");
  const categoryCollection = db.collection("categories");
  const listingCollection = db.collection("listings");
  const now = new Date();

  try {
    for (const category of categories) {
      await categoryCollection.updateOne(
        { slug: category.slug },
        { $setOnInsert: { ...category, createdAt: now, updatedAt: now } },
        { upsert: true },
      );
    }

    for (const seller of sellers) {
      await users.updateOne(
        { email: seller.email },
        {
          $setOnInsert: {
            ...seller,
            image: seller.profileImage,
            role: "seller",
            sellerStatus: "approved",
            isBanned: false,
            wishlist: [],
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }

    const sellerProfiles = new Map();
    for (const seller of sellers) {
      const profile = await users.findOne({ email: seller.email });
      if (!profile) {
        throw new Error(`Demo seller profile was not created: ${seller.email}`);
      }
      sellerProfiles.set(seller.email, {
        id: profile._id.toString(),
        name: profile.name,
      });
    }

    for (const [index, listing] of listings.entries()) {
      const seller = sellerProfiles.get(listing.sellerEmail);
      if (!seller) {
        throw new Error(`No demo seller for listing: ${listing.title}`);
      }
      await listingCollection.updateOne(
        { title: listing.title, sellerEmail: listing.sellerEmail },
        {
          $setOnInsert: {
            ...listing,
            sellerId: seller.id,
            sellerName: seller.name,
            images: [listing.image],
            status: "approved",
            isFeatured: index < 4,
            views: 0,
            createdAt: new Date(now.getTime() - index * 86_400_000),
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }

    console.log(`Seed complete: ${categories.length} categories, ${listings.length} listings, ${sellers.length} demo seller records.`);
  } finally {
    await closeDB();
  }
}

seed().catch((error) => {
  console.error("Seed failed:", error);
  process.exitCode = 1;
});
