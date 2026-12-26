import type { CanonicalCategoryName } from "@outlayr/money/contract";

export const printColors = {
    light: {
        ink: "#17150f",
        paper: "#f2f0ea",
        red: "#c2371b",
        blue: "#367eb5",
        green: "#41865d",
        tan: "#ac7137",
        pink: "#b4647a",
        yellow: "#fdcc41",
        white: "#ffffff",
        black: "#17150f",
    },
    dark: {
        ink: "#f2efe8",
        paper: "#17150f",
        red: "#ec603b",
        blue: "#65b3ee",
        green: "#6dc088",
        tan: "#de9a59",
        pink: "#e78ba4",
        yellow: "#fdcc41",
        white: "#ffffff",
        black: "#17150f",
    },
};

type Layer = readonly [color: keyof typeof printColors.light, path: string, strokeWidth?: number];

export const accountArt = {
    Cash: [
        ["green", "M8 27H92V76H8Z"],
        ["paper", "M15 36H85V68H15Z", 2],
        ["ink", "M15 84H92", 3],
        ["paper", "M49 34a15 17 0 1 0 1 0"],
        ["ink", "M55 44q-11-4-11 2t6 5q8 2 5 7t-11 0m6-19v24", 3],
    ],
    Card: [
        ["blue", "M6 32Q6 23 15 23H84Q94 23 94 32V75Q94 82 85 82H15Q6 82 6 75Z"],
        ["black", "M6 35H94V48H6Z"],
        ["white", "M17 70H42M50 70H65", 3],
        ["yellow", "M15 52h14v10H15Z"],
    ],
    Bank: [
        ["red", "M6 38L50 9L94 38Z"],
        ["ink", "M21 47v26m19-26v26m20-26v26m19-26v26", 10],
        ["ink", "M11 82H89M5 90h90", 5],
        ["paper", "M49 21a5 5 0 1 0 1 0"],
    ],
} as const satisfies Record<string, readonly Layer[]>;

export const expenseArt = {
    Groceries: [
        ["green", "M23 52Q-2 4 25 20Q26 0 39 16L41 42Q48 2 62 6Q76 10 55 50Z"],
        ["yellow", "M55 46L78 8Q85 2 91 13Q96 22 73 52"],
        ["black", "M78 16l8 5m-15 5 10 6m-16 4 10 6", 3],
        ["tan", "M11 35H87L80 92H20Z"],
        ["yellow", "M11 35H87L85 45H13Z"],
        ["white", "M32 52C32 80 67 80 67 52", 4],
        ["ink", "M20 92h60M15 45h69", 2],
    ],
    "Dining Out": [
        ["yellow", "M8 51Q14 18 51 18Q85 18 92 51ZM10 66H91Q89 84 73 84H26Q11 84 10 66Z"],
        ["black", "M12 60H88", 11],
        ["red", "M10 49H88L65 65Z"],
        ["green", "M6 49Q13 42 21 49T37 49T53 49T69 49T87 49T94 49", 6],
        ["black", "M28 33l4-2m9 7 4-2m8-10 4 2m10 7 4 2", 3],
    ],
    Coffee: [
        ["red", "M18 39H78Q80 80 54 84H39Q18 80 18 39Z"],
        ["red", "M76 46C103 32 96 72 70 68", 8],
        ["black", "M19 40Q50 32 78 40Q49 51 19 40"],
        ["ink", "M35 31Q40 26 34 19T35 8M50 29Q57 23 50 17T51 5M64 30Q70 25 65 19", 3],
        ["white", "M27 54Q28 69 39 73", 3],
        ["ink", "M11 83Q48 91 86 82", 3.5],
    ],
    Transport: [
        ["blue", "M7 29H93V46Q82 50 93 57V77H7V58Q19 51 7 46Z"],
        ["paper", "M70 32v5m0 6v5m0 6v5m0 6v8", 3],
        ["white", "M25 61V41l14 14 14-14v20", 5],
        ["ink", "M13 77h74M14 19H72M24 12H50", 3],
    ],
    Fuel: [
        ["ink", "M62 50C89 37 61 82 81 79Q88 78 86 56L84 32L75 22", 5],
        ["red", "M14 85L18 19Q19 12 28 12H57Q65 12 65 22V85Z"],
        ["paper", "M25 22H58V43H25Z"],
        ["yellow", "M43 49C20 81 65 81 43 49"],
        ["ink", "M10 86H71M84 34L82 44", 5],
    ],
    Rent: [
        ["yellow", "M13 74L53 34L61 42L50 53L57 60L50 67L43 60L37 66L44 73L36 81L29 74L21 82Z"],
        ["yellow", "M44 32a21 21 0 1 0 42 0a21 21 0 1 0 -42 0"],
        ["paper", "M62 27a7 7 0 1 0 14 0a7 7 0 1 0 -14 0"],
        ["ink", "M12 90L31 90", 3],
    ],
    Home: [
        ["tan", "M18 42H82V86H18Z"],
        ["red", "M6 46L47 9L94 45Z"],
        ["yellow", "M56 54H74V72H56Z"],
        ["paper", "M28 86V58Q37 50 46 58V86Z"],
        ["ink", "M9 87H90M65 54v18M56 63h18", 3],
    ],
    Utilities: [
        ["yellow", "M32 67C29 55 16 52 18 32C22 -2 81 0 82 34C83 51 69 55 67 67Z"],
        ["black", "M43 65L36 39L48 49L62 37L55 65", 3],
        ["blue", "M31 64H68L65 84H34Z"],
        ["ink", "M35 71H65M36 79H63M44 90H55M6 21L12 25M89 24L95 19", 4],
    ],
    "Phone & Internet": [
        ["blue", "M22 10Q22 5 30 5H68Q76 5 76 14V85Q76 93 67 93H30Q21 93 21 85Z"],
        ["paper", "M28 17H70V76H28Z"],
        ["red", "M34 39Q49 25 64 39M41 47Q49 40 57 47M49 55v1", 5],
        ["black", "M45 84H54", 3],
    ],
    Subscriptions: [
        ["pink", "M16 23H75V87H16Z"],
        ["red", "M16 23H75V37H16Z"],
        ["white", "M37 46L60 59L37 73Z"],
        ["black", "M29 18v11M58 18v11", 5],
    ],
    Healthcare: [
        ["blue", "M14 62L62 14Q73 3 85 15Q97 27 86 38L38 86Q27 97 15 85Q3 73 14 62Z"],
        ["paper", "M33 50L50 33L67 50L50 67Z"],
        ["black", "M22 71l1 1M29 78l1 1M70 22l1 1M77 29l1 1", 4],
    ],
    Fitness: [
        ["ink", "M18 50H82", 11],
        ["green", "M12 23H32V77H12ZM68 23H88V77H68Z"],
        ["blue", "M4 35H13V65H4ZM87 35H96V65H87Z"],
    ],
    Shopping: [
        ["blue", "M13 31H84L92 89H6Z"],
        ["ink", "M29 41C27 -4 69 -5 68 41", 5],
        ["yellow", "M58 46L73 42L88 61L67 77L55 57Z"],
        ["black", "M65 52l1 1", 4],
        ["white", "M15 82L20 48", 3],
    ],
    Fashion: [
        ["pink", "M33 11Q50 23 66 11L95 33L80 52L70 45L73 88H26L29 45L19 52L5 33Z"],
        ["ink", "M33 11Q50 41 66 11M26 81H73", 3],
        ["yellow", "M52 39H66V52L59 56L52 52Z"],
    ],
    Entertainment: [
        ["yellow", "M17 42C3 36 9 18 22 24Q23 5 39 16Q48 -2 63 16Q80 9 79 25C95 18 99 44 78 46Z"],
        ["white", "M15 35H87L76 90H25Z"],
        ["red", "M15 35H29L37 90H25ZM44 35H58L56 90H46ZM73 35H87L76 90H65Z"],
        ["ink", "M13 35H88M25 90H76M36 26q5-10 12-4M63 24q7-5 9 2", 3],
    ],
    Travel: [
        ["ink", "M34 24V11H63V24M27 80v10M73 80v10", 6],
        ["tan", "M10 31Q10 23 19 23H81Q90 23 90 32V74Q90 82 81 82H20Q10 82 10 72Z"],
        ["yellow", "M24 23H33V82H24ZM66 23H75V82H66Z"],
        ["blue", "M40 44L58 36L65 52L47 60Z"],
        ["white", "M49 46l8 3", 3],
    ],
    Education: [
        ["red", "M19 12H80V75H20Q9 75 11 84V23Q11 12 19 12Z"],
        ["ink", "M24 13V74M79 74H21Q4 79 19 88H82", 4],
        ["yellow", "M36 29H70V44H36Z"],
        ["blue", "M63 74H74V96L68 90L63 96Z"],
        ["ink", "M37 52H60", 3],
    ],
    Gifts: [
        ["red", "M47 32C4 28 27 -12 50 28C67 -13 98 21 51 31", 6],
        ["green", "M15 42H85V88H15Z"],
        ["yellow", "M9 29H91V47H9Z"],
        ["red", "M43 28H57V88H43Z"],
        ["ink", "M14 47H86", 3],
    ],
    Pets: [
        ["tan", "M17 54L14 13L37 27Q49 22 63 27L87 13L84 55Q81 85 50 87Q17 85 17 54"],
        ["black", "M33 47v4M67 47v4", 6],
        ["pink", "M42 58H58L50 67Z"],
        ["black", "M50 66Q44 74 38 68M50 66Q56 74 62 68", 3],
        ["ink", "M27 61L5 57M28 68L9 74M73 61L94 56M73 68L93 74", 3],
    ],
    Family: [
        ["red", "M51 87L14 50C-7 24 26 1 50 29C74 1 107 24 86 50Z"],
        ["yellow", "M49 68L33 50C26 38 43 33 50 45C59 31 73 41 66 51Z"],
        ["ink", "M10 14L18 19M88 12L82 17M50 6V14", 3],
    ],
    "Personal Care": [
        ["ink", "M47 32V12H69L76 21M34 12H55", 5],
        ["pink", "M17 88V48Q17 29 35 29H62Q79 29 79 49V88Z"],
        ["paper", "M27 49H69V75H27Z"],
        ["green", "M47 71Q26 48 47 61Q66 40 47 71"],
        ["blue", "M80 28Q66 47 88 43Q92 38 80 28"],
    ],
    Insurance: [
        ["ink", "M49 12V80Q49 97 34 89Q29 86 30 79", 5],
        ["blue", "M5 54C10 1 88 0 95 54Q80 43 65 54Q50 45 35 54Q20 43 5 54"],
        ["green", "M35 54Q35 26 49 16Q64 28 65 54Q50 45 35 54"],
        ["ink", "M12 26l4-10M84 25l5-10M76 72l4-10", 3],
    ],
    Taxes: [
        ["tan", "M18 6H81V91L72 85L61 91L50 85L39 91L28 85L18 91Z"],
        ["paper", "M25 14H74V74H25Z"],
        ["red", "M39 54L61 27", 5],
        ["red", "M39 31v1M61 51v1", 9],
        ["ink", "M35 64H65", 3],
    ],
} as const satisfies Record<CanonicalCategoryName<"expense">, readonly Layer[]>;
