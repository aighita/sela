export const blogPosts = [
  {
    slug: "discovering-sounds-by-feel",
    title: "Discovering sounds by feel",
    category: "Discovery",
    readTime: "2 min read",
    summary: "A starting point for finding recordings by their sonic character, beyond names and tags.",
    color: "bg-teal-50 text-teal-900",
    paragraphs: [
      "Sometimes you know the sound you want before you know what to call it. It might be the weight of a bass note, the softness of a piano, or the grain of a field recording. A useful search starts with something you can hear.",
      "Audio embeddings give recordings a numerical representation. Comparing those representations can surface sounds with related characteristics, even when their filenames and descriptions have little in common. The results are invitations to listen, rather than guarantees that two sounds will work together.",
      "Start with a recording you like, explore its neighbors, and keep the surprises. This sample article will be replaced with listening examples and a practical discovery guide.",
    ],
  },
  {
    slug: "between-two-sounds",
    title: "What lives between two sounds?",
    category: "Inside Sela",
    readTime: "2 min read",
    summary: "Following a path through audio vectors, one existing recording at a time.",
    color: "bg-violet-50 text-violet-900",
    paragraphs: [
      "Pick two recordings that feel far apart. A sound path asks a simple question: which recordings in the catalog sit closest to the points between them?",
      "Sela’s sound path interpolates between normalized audio vectors and finds a catalog match at each step using cosine similarity. It is a way to explore existing recordings. It does not generate new audio or crossfade the endpoints.",
      "A small catalog can return the same recording at multiple steps. That repetition reveals gaps in the collection rather than a continuous audible transformation. This sample article will become a walkthrough of the sound path view.",
    ],
  },
  {
    slug: "building-a-listening-library",
    title: "Building a library you want to return to",
    category: "Workflow",
    readTime: "2 min read",
    summary: "A few ideas for collecting sounds with context, curiosity, and room for unexpected connections.",
    color: "bg-orange-50 text-orange-900",
    paragraphs: [
      "A useful sound library is more than a folder of files. A name, a source, and a short note about why a recording caught your attention can make it easier to find the right material later.",
      "Listen across categories. A mechanical recording might suggest a rhythm; a sustained instrument might feel like a texture. Organizing by the role a sound could play can reveal connections that genre labels miss.",
      "Keep the artist and license information alongside each recording, and check the terms before reusing it. This sample article will be expanded with a practical library workflow.",
    ],
  },
];
