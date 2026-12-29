const fs = require('fs');
const path = require('path');
const { evaluateCompliance, loadRules } = require('./src/services/ruleEngine');
const { predictShelfLife } = require('./src/services/shelfLifeEngine');

const CATEGORIES = ['soap', 'lotion', 'perfume', 'hairoil', 'talcum'];
const NUM_PER_CATEGORY = 200; 

function generateFormulation(rules, intendedState) {
  const ingredients = [];
  let ruleToMakeBorderlineOrNonCompliant = null;
  
  if (intendedState !== 'COMPLIANT') {
    const validRules = rules.filter(r => r.type !== 'GROUP_MAX');
    if (validRules.length > 0) {
      ruleToMakeBorderlineOrNonCompliant = validRules[Math.floor(Math.random() * validRules.length)];
    }
  }

  for (const rule of rules) {
    if (rule.type === 'GROUP_MAX') continue; 
    
    let stateForThisRule = 'COMPLIANT';
    if (ruleToMakeBorderlineOrNonCompliant && ruleToMakeBorderlineOrNonCompliant.id === rule.id) {
        stateForThisRule = intendedState;
    }

    let limit = rule.limit;
    if (rule.unit === 'ppm') limit = limit / 10000;

    let val = limit;
    if (rule.type === 'BANNED') {
      val = (stateForThisRule === 'NON_COMPLIANT') ? 0.01 : 0;
    } else if (rule.type === 'MIN_LIMIT') {
      if (stateForThisRule === 'COMPLIANT') val = limit * 1.2;
      else if (stateForThisRule === 'BORDERLINE') val = limit * 1.05;
      else val = limit * 0.8;
    } else { // MAX_LIMIT
      if (stateForThisRule === 'COMPLIANT') val = limit * 0.8;
      else if (stateForThisRule === 'BORDERLINE') val = limit * 0.95;
      else val = limit * 1.2;
    }

    if (val > 0 || rule.type === 'BANNED') {
      ingredients.push({ substance_id: rule.target_code, value_percent: val });
    }
  }
  return ingredients;
}

async function runExperiments() {
  console.log("=== EXPERIMENT A & B: Rule-Engine & Category Validation ===");
  const results = {};
  let overall = { TP:0, TN:0, FP:0, FN:0, Total:0 };

  for (const category of CATEGORIES) {
    const rules = loadRules(category).rules;
    let catMetrics = { TP:0, TN:0, FP:0, FN:0, Total:0 };

    for (let i = 0; i < NUM_PER_CATEGORY; i++) {
      let intendedState = i < 100 ? 'COMPLIANT' : (i < 160 ? 'NON_COMPLIANT' : 'BORDERLINE');
      const groundTruthRisky = (intendedState !== 'COMPLIANT');
      
      const ingredients = generateFormulation(rules, intendedState);
      const res = evaluateCompliance(ingredients, [], category);
      const systemRisky = (res.status === 'NON-COMPLIANT' || res.status === 'BORDERLINE');

      if (groundTruthRisky && systemRisky) catMetrics.TP++;
      else if (!groundTruthRisky && !systemRisky) catMetrics.TN++;
      else if (!groundTruthRisky && systemRisky) catMetrics.FP++;
      else if (groundTruthRisky && !systemRisky) catMetrics.FN++;
      
      catMetrics.Total++;
    }

    const accuracy = ((catMetrics.TP + catMetrics.TN) / catMetrics.Total) * 100;
    const precision = catMetrics.TP / (catMetrics.TP + catMetrics.FP) * 100;
    const recall = catMetrics.TP / (catMetrics.TP + catMetrics.FN) * 100;
    const f1 = 2 * (precision * recall) / (precision + recall) || 0;
    
    results[category] = { N: catMetrics.Total, Accuracy: accuracy, Precision: precision, Recall: recall, F1: f1 };
    
    overall.TP += catMetrics.TP;
    overall.TN += catMetrics.TN;
    overall.FP += catMetrics.FP;
    overall.FN += catMetrics.FN;
    overall.Total += catMetrics.Total;
  }

  const oAcc = ((overall.TP + overall.TN) / overall.Total) * 100;
  const oPre = overall.TP / (overall.TP + overall.FP) * 100;
  const oRec = overall.TP / (overall.TP + overall.FN) * 100;
  const oF1 = 2 * (oPre * oRec) / (oPre + oRec);

  console.log("Category\tN\tAccuracy\tPrecision\tRecall\tF1");
  for (const cat of CATEGORIES) {
    const r = results[cat];
    console.log(`${cat}\t\t${r.N}\t${r.Accuracy.toFixed(1)}%\t\t${r.Precision.toFixed(1)}%\t\t${r.Recall.toFixed(1)}%\t${r.F1.toFixed(1)}%`);
  }
  console.log(`Overall\t\t${overall.Total}\t${oAcc.toFixed(1)}%\t\t${oPre.toFixed(1)}%\t\t${oRec.toFixed(1)}%\t${oF1.toFixed(1)}%`);


  console.log("\n=== EXPERIMENT F: Shelf-Life Sensitivity ===");
  // Baseline: 25C, 40% RH, Semi-Sealed
  const baseFormulation = { category: 'soap', ingredientMap: new Map(), phValue: 7, waterPercent: 10 };
  
  const baseRes = await predictShelfLife({ ...baseFormulation, packagingType: 'SEMI_SEALED', environments: ['room_temp'] });
  const highTempRes = await predictShelfLife({ ...baseFormulation, packagingType: 'SEMI_SEALED', environments: ['extreme_heat'] }); // 50C, 60%RH
  const highHumidRes = await predictShelfLife({ ...baseFormulation, packagingType: 'SEMI_SEALED', environments: ['hot_humid'] }); // 40C, 75%RH
  const poorPkgRes = await predictShelfLife({ ...baseFormulation, packagingType: 'OPEN', environments: ['room_temp'] });

  console.log(`Condition\t\tPredicted Min Months`);
  console.log(`Baseline (25C,40%RH,Semi)\t${baseRes.environments[0].predicted_min_months}`);
  console.log(`High Temp (50C,60%RH)\t${highTempRes.environments[0].predicted_min_months}`);
  console.log(`High Humidity (40C,75%RH)\t${highHumidRes.environments[0].predicted_min_months}`);
  console.log(`Poor Packaging (Open)\t${poorPkgRes.environments[0].predicted_min_months}`);


  console.log("\n=== EXPERIMENT G: Computational Performance ===");
  const testCounts = [100, 1000, 5000, 10000, 50000];
  const dummyRules = loadRules('soap').rules;
  const dummyFormulation = generateFormulation(dummyRules, 'COMPLIANT');
  
  console.log("Formulations\tTotal Time (ms)\tAvg. Time/Formulation (ms)");
  for (const count of testCounts) {
    const start = performance.now();
    for (let i=0; i<count; i++) {
      evaluateCompliance(dummyFormulation, [], 'soap');
    }
    const end = performance.now();
    const duration = end - start;
    console.log(`${count}\t\t${duration.toFixed(2)}\t\t${(duration/count).toFixed(4)}`);
  }
}

runExperiments();
