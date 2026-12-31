import { useState } from "react";

import { Categories } from "@/screens/categories";

export default function CategoriesScreen() {
    const [income, setIncome] = useState(false);

    return <Categories income={income} onIncomeChange={setIncome} />;
}
