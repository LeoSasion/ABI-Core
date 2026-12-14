export type AibiDomainContractStatus = "ready" | "partial" | "planned";

export interface AibiDomainObjectContract {
  id: string;
  label: string;
  category: "commercial" | "operation" | "supply_chain" | "source" | "governance";
  primaryKeys: string[];
  semanticHints: string[];
  evidenceFiles: string[];
}

export interface AibiDomainSemanticFieldContract {
  id: string;
  label: string;
  objectTypeId: string;
  role: "metric" | "dimension" | "time" | "identity" | "status";
  aliases: string[];
  requiredFor: string[];
}

export interface AibiDomainLinkKeyContract {
  id: string;
  label: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
  canonicalKey: string;
  strength: "strong" | "medium" | "weak" | "derived";
  caveats: string[];
}

export interface AibiDomainFunctionContract {
  id: string;
  label: string;
  sourceAnalysisId: string;
  inputObjectTypeIds: string[];
  requiredSemanticFieldIds: string[];
  resultEvidenceFiles: string[];
  status: AibiDomainContractStatus;
}

export interface AibiDomainActionGateContract {
  id: string;
  label: string;
  actionTypeId: string;
  targetObjectTypeIds: string[];
  confirmationPolicy: "always_confirm" | "draft_only";
  evidenceFiles: string[];
}

export interface AibiDomainEvidenceContract {
  id: string;
  artifactFile: string;
  role: "source" | "semantic" | "relationship" | "function" | "action" | "ontology" | "quality";
  producedBy: string;
  requiredFor: string[];
}

export interface DomainPack<Id extends string = string> {
  version: 1;
  id: Id;
  label: string;
  industry: string;
  ontologyDomain: string;
  description: string;
  extensionGuidance: string[];
  objectTypes: AibiDomainObjectContract[];
  semanticFields: AibiDomainSemanticFieldContract[];
  linkKeys: AibiDomainLinkKeyContract[];
  functionContracts: AibiDomainFunctionContract[];
  actionGates: AibiDomainActionGateContract[];
  evidenceContracts: AibiDomainEvidenceContract[];
}

// Every industry uses the same evidence boundary; Domain Packs only add business semantics.
export function buildCoreEvidenceContracts(): AibiDomainEvidenceContract[] {
  const contracts: AibiDomainEvidenceContract[] = [
    {
      id: "source_intelligence_manifest",
      artifactFile: "source-intelligence-manifest.json",
      role: "source",
      producedBy: "DuckDB source intelligence",
      requiredFor: ["source workbench", "retrieval context"],
    },
    {
      id: "source_profile",
      artifactFile: "source-profile-generic.json",
      role: "source",
      producedBy: "source profiler",
      requiredFor: ["objectTypes", "sourceBindings"],
    },
    {
      id: "semantic_field_candidates",
      artifactFile: "semantic-field-candidates.json",
      role: "semantic",
      producedBy: "semantic candidate scorer",
      requiredFor: ["semanticFields", "metric functions"],
    },
    {
      id: "source_user_confirmations",
      artifactFile: "source-user-confirmations.json",
      role: "semantic",
      producedBy: "source confirmation overlay",
      requiredFor: ["user-confirmed field and observation bindings"],
    },
    {
      id: "relationship_discovery",
      artifactFile: "relationship-discovery.json",
      role: "relationship",
      producedBy: "relationship discovery",
      requiredFor: ["linkKeys"],
    },
    {
      id: "relationship_coverage_matrix",
      artifactFile: "relationship-coverage-matrix.json",
      role: "relationship",
      producedBy: "relationship coverage builder",
      requiredFor: ["relationship action gates"],
    },
    {
      id: "metric_sql_compiler",
      artifactFile: "metric-sql-compiler.json",
      role: "function",
      producedBy: "metric SQL compiler",
      requiredFor: ["functionContracts"],
    },
    {
      id: "metric_query_results",
      artifactFile: "metric-query-results.json",
      role: "function",
      producedBy: "DuckDB query runtime",
      requiredFor: ["business conclusions", "artifact charts"],
    },
    {
      id: "source_readiness_diagnostics",
      artifactFile: "source-readiness-diagnostics.json",
      role: "quality",
      producedBy: "source readiness diagnostics",
      requiredFor: ["gap plans"],
    },
    {
      id: "analysis_requirement_catalog",
      artifactFile: "analysis-requirement-catalog.json",
      role: "semantic",
      producedBy: "analysis requirement catalog",
      requiredFor: ["missing data requests"],
    },
    {
      id: "source_quality_diagnostics",
      artifactFile: "source-quality-diagnostics.json",
      role: "quality",
      producedBy: "source quality diagnostics",
      requiredFor: ["permission and quality policy"],
    },
    {
      id: "action_registry",
      artifactFile: "action-registry.jsonl",
      role: "action",
      producedBy: "Action Registry",
      requiredFor: ["action lifecycle"],
    },
    {
      id: "aibi_ontology",
      artifactFile: "aibi-ontology.json",
      role: "ontology",
      producedBy: "src/aibiOntology.ts",
      requiredFor: ["ontology lookup", "agent retrieval"],
    },
  ];
  return contracts.map((contract) => ({ ...contract, requiredFor: [...contract.requiredFor] }));
}

export const unclassifiedDomainPack: DomainPack<"unclassified"> = {
  version: 1,
  id: "unclassified",
  label: "待识别数据域",
  industry: "domain-neutral",
  ontologyDomain: "unclassified",
  description:
    "平台中性入口：只执行文件读取、结构画像、质量诊断、关系发现和证据治理，不预设行业对象、指标或动作。",
  extensionGuidance: [
    "先从当前 workspace/sourceRun 生成结构、质量和关系证据，再由用户选择或确认 Domain Pack。",
    "未激活行业包时不得生成行业指标、行业工具或行业结论。",
    "Domain Pack 必须通过显式注册扩展语义、函数、查询和动作，不得修改平台默认事实。",
  ],
  objectTypes: [],
  semanticFields: [],
  linkKeys: [],
  functionContracts: [],
  actionGates: [],
  evidenceContracts: buildCoreEvidenceContracts(),
};
