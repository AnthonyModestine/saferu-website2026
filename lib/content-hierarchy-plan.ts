/**
 * Approved Content Library hierarchy plan (Preview).
 * Shared by migration runner and redirect table — keep in sync with HIERARCHY_DRY_RUN.
 */

export const HIERARCHY_MIGRATION_ID = "content-hierarchy-reorg-v2"

export type HierarchySub = {
  id: string
  title: string
  description: string
  icon: string
  /** Existing subcategory id to reuse/replace (rename). */
  reuseOf?: string | null
  articles: string[]
}

export type HierarchyCategoryPlan = {
  categoryId: string
  subcategories: HierarchySub[]
  removeSubcategoryIds: string[]
}

export const HIERARCHY_PLAN: HierarchyCategoryPlan[] = [
  {
    categoryId: "crime-prevention",
    removeSubcategoryIds: [],
    subcategories: [
      {
        id: "vehicle-security",
        title: "Vehicle Security",
        description: "Auto theft and vehicle break-in prevention",
        icon: "Car",
        reuseOf: "vehicle",
        articles: ["9pm-routine", "auto-theft", "catalytic-converter"],
      },
      {
        id: "scams-fraud",
        title: "Scams & Fraud",
        description: "Recognize and avoid common scams and fraud",
        icon: "AlertTriangle",
        reuseOf: "scams",
        articles: [
          "bank-check-scams",
          "email-phishing-scams",
          "fraud-awareness",
          "job-scams",
          "phone-scams",
          "text-message-scams",
        ],
      },
      {
        id: "home-security",
        title: "Home Security",
        description: "Home security and residential safety tips",
        icon: "Home",
        reuseOf: "home",
        articles: ["burglary-prevention", "everyday-home-security", "vacation-safety-tips"],
      },
      {
        id: "traffic-safety",
        title: "Traffic Safety",
        description: "Road safety and traffic awareness",
        icon: "TrafficCone",
        reuseOf: "traffic",
        articles: [
          "move-over",
          "click-it-or-ticket",
          "distracted-driving",
          "drive-sober",
          "work-zone",
        ],
      },
      {
        id: "cyber-safety",
        title: "Cyber Safety",
        description: "Online safety and digital security",
        icon: "Shield",
        reuseOf: "cyber",
        articles: ["cyber-security", "cyber-security-kids"],
      },
      {
        id: "personal-property-safety",
        title: "Personal & Property Safety",
        description: "Personal safety and property protection",
        icon: "MoreHorizontal",
        reuseOf: "other",
        articles: ["general-theft", "distressed-hand-signals"],
      },
    ],
  },
  {
    categoryId: "weather-preparedness",
    removeSubcategoryIds: ["articles"],
    subcategories: [
      {
        id: "severe-weather",
        title: "Severe Weather",
        description: "Thunderstorms, tornadoes, and severe weather safety",
        icon: "CloudLightning",
        articles: ["thunderstorm-preparedness", "tornado-preparedness", "tornado-aftermath"],
      },
      {
        id: "hurricanes",
        title: "Hurricanes",
        description: "Hurricane preparedness and aftermath",
        icon: "CloudLightning",
        articles: ["hurricane-preparedness", "hurricane-aftermath"],
      },
      {
        id: "extreme-temperatures",
        title: "Extreme Temperatures",
        description: "Heat and winter weather preparedness",
        icon: "Thermometer",
        articles: ["extreme-heat-preparedness", "winter-weather-preparedness"],
      },
      {
        id: "environmental-conditions",
        title: "Environmental Conditions",
        description: "Air quality and drought safety",
        icon: "CloudLightning",
        articles: ["air-quality-safety", "drought-safety"],
      },
    ],
  },
  {
    categoryId: "fire-prevention",
    removeSubcategoryIds: [
      "cooking-kitchen-safety",
      "home-fire-safety",
      "home-fire",
      "fire-protection-escape",
      "escape-planning",
      "lithium-ion-battery-safety",
      "awareness-education",
      "fire-service-recruitment",
    ],
    subcategories: [
      {
        id: "cooking",
        title: "Cooking",
        description: "Prevent cooking and kitchen fires",
        icon: "Flame",
        articles: ["frying-fires", "grease-fires", "grilling-fires", "oven-fires"],
      },
      {
        id: "heating",
        title: "Heating",
        description: "Fireplace and space heater fire safety",
        icon: "Flame",
        articles: ["fireplace-fires", "space-heater-safety"],
      },
      {
        id: "lithium-ion-batteries",
        title: "Lithium-Ion Batteries",
        description: "Safe use and storage of lithium-ion batteries",
        icon: "Flame",
        articles: [
          "lithium-ion-battery-general",
          "lithium-ion-battery-flying",
          "lithium-ion-battery-recreational",
          "lithium-ion-battery-vehicle",
        ],
      },
      {
        id: "electrical",
        title: "Electrical",
        description: "Appliance and electrical fire safety",
        icon: "Flame",
        articles: ["appliances", "outlet-extension-cords"],
      },
      {
        id: "preparedness",
        title: "Preparedness",
        description: "Alarms, extinguishers, escape plans, and campus tips",
        icon: "DoorOpen",
        articles: [
          "fire-extinguisher-safety",
          "smoke-and-co-alarms",
          "home-escape-plans",
          "campus-fire-tips",
        ],
      },
      {
        id: "other",
        title: "Other",
        description: "Fire prevention campaigns and recruitment",
        icon: "Flame",
        articles: [
          "burn-awareness-week",
          "fire-prevention-week-2025",
          "fire-prevention-week-2026",
          "recruiting-volunteers",
        ],
      },
    ],
  },
  {
    categoryId: "community-awareness",
    removeSubcategoryIds: ["senior-safety"],
    subcategories: [
      {
        id: "child-school-safety",
        title: "Child & School Safety",
        description: "Child and school safety resources",
        icon: "Baby",
        reuseOf: "child-safety",
        articles: ["baby-safety-month", "bullying", "school-bus-safety"],
      },
      {
        id: "animal-pet-safety",
        title: "Animal & Pet Safety",
        description: "Pet and animal safety tips",
        icon: "Heart",
        articles: ["lost-found-animals", "pet-safety"],
      },
      {
        id: "health-wellness",
        title: "Health & Wellness",
        description: "Community health and wellness safety",
        icon: "Heart",
        articles: ["fentanyl-safety", "mental-health", "substance-abuse-prevention"],
      },
      {
        id: "outdoor-recreational-safety",
        title: "Outdoor & Recreational Safety",
        description: "Outdoor and recreational activity safety",
        icon: "Users",
        articles: ["recreational-activities-safety", "water-beach-safety"],
      },
      {
        id: "neighborhood-community",
        title: "Neighborhood & Community",
        description: "Neighborhood and community safety",
        icon: "Users",
        reuseOf: "neighborhood-watch",
        articles: ["waste-management"],
      },
    ],
  },
  {
    categoryId: "natural-disaster",
    removeSubcategoryIds: [],
    subcategories: [
      {
        id: "earthquakes-landslides",
        title: "Earthquakes & Landslides",
        description: "Earthquake and landslide safety",
        icon: "Activity",
        reuseOf: "earthquake",
        articles: ["earthquake-safety", "landslide-safety"],
      },
      {
        id: "flooding",
        title: "Flooding",
        description: "Flood safety before, during, and after",
        icon: "Waves",
        reuseOf: "flooding",
        articles: ["flood-preparedness", "flood-aftermath"],
      },
      {
        id: "tsunamis",
        title: "Tsunamis",
        description: "Tsunami preparedness and safety",
        icon: "Waves",
        articles: ["tsunami-safety"],
      },
      {
        id: "wildfires",
        title: "Wildfires",
        description: "Wildfire preparedness and safety",
        icon: "Flame",
        reuseOf: "wildfire",
        articles: ["wildfire-safety"],
      },
      {
        id: "volcanoes",
        title: "Volcanoes",
        description: "Volcano preparedness and safety",
        icon: "Activity",
        articles: ["volcano-safety"],
      },
    ],
  },
]

export const TITLE_OVERRIDES: Record<string, string> = {
  "email-phishing-scams": "Email & Phishing Scams",
  "home-escape-plans": "Home Escape Preparedness",
  "everyday-home-security": "Everyday Home Security",
  "substance-abuse-prevention": "Substance Abuse and Addiction Prevention",
  "lithium-ion-battery-general": "Lithium-Ion Battery Safety",
  "fraud-awareness": "Fraud Awareness",
  "burn-awareness-week": "Burn Awareness Week",
  "fire-prevention-week-2025": "Fire Prevention Week 2025",
  "fire-prevention-week-2026": "Fire Prevention Week 2026",
  "mental-health": "Mental Health",
  "landslide-safety": "Landslide Safety",
  "tsunami-safety": "Tsunami Safety",
  "volcano-safety": "Volcano Safety",
}

/** Find destination for an article id within the approved plan. */
export function findArticleDestination(articleId: string): {
  categoryId: string
  subcategoryId: string
  subcategoryTitle: string
} | null {
  for (const cat of HIERARCHY_PLAN) {
    for (const sub of cat.subcategories) {
      if (sub.articles.includes(articleId)) {
        return {
          categoryId: cat.categoryId,
          subcategoryId: sub.id,
          subcategoryTitle: sub.title,
        }
      }
    }
  }
  return null
}
