---
name: API 요청 스키마
description: Orval 요청 타입 중복 방지
---
OpenAPI 객체 요청 본문은 별도 이름을 붙인 components.schemas를 참조한다.
**Why:** 인라인 요청 객체를 쓰면 Orval이 생성하는 요청 타입과 Zod 값이 같은 이름으로 재수출되어 TS2308이 발생할 수 있다.
**How to apply:** 새 요청 타입 이름은 자동 생성되는 operationId + Body와 다르게 지정한다.
