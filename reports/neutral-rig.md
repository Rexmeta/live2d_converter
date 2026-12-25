# 정자세 아바타

앱의 기본 복원 방식은 정자세다. 기존 클라이언트 호환을 위해 서버에서 복원 방식이 생략됐을 때의 선택 규칙은 유지한다. 새 클라이언트는 `POST /puppet`에 `restoration: "neutral"`, `style: "illustration"`, `volume: false`, `complete: false`, `description: ""`을 사용한다. 이름과 원본 이미지의 base64가 필요하다. 범위는 `face`, `upper`, `full` 중 하나다. 기존 작업 조회로 미리보기와 HTML 및 ZIP을 받는다.

## 실행

서버의 기존 빌드가 `engine/setup.sh`를 호출한다. 서버 런타임에도 저장소 루트의 `.cache/puppet`이 있어야 한다. 설치할 때 가중치를 다운로드하고 SHA-256을 검증한 뒤 CPU에서 쓸 ONNX 그래프를 만든다. 앱 사용 중 모델 다운로드는 없다. 원본 파일과 가중치는 캐릭터 HTML에 복사하지 않는다. 별도 사용자 배경을 선택한 경우 배경 이미지는 포함된다.

기본 생성은 서버에서 로컬 추론을 사용한다. 사용자 입력을 외부 이미지 편집기에 전송하지 않는다. 사용자가 AI 보완을 직접 켜면 생성할 때마다 분리된 인물을 계정 설정에 따라 OpenAI 또는 Gemini로 한 번 보낸다. 이미지 편집 결과가 실패해도 자동 재시도하지 않는다. 외부 편집 결과에 원본과 다른 장식이 생길 수 있다. 원본의 얼굴이 검출됐을 때는 머리와 피부색이 크게 달라진 결과를 거부한다. 보완 결과 거부 시에도 외부 편집 요금이 발생할 수 있다.

## 생성과 재생

1. `prepare.py`가 배경을 분리한다. `landmarks.py`가 일러스트의 얼굴에서 28개 기준점을 검출하고 눈 중심 간격을 110으로 정규화한다. 머리 기울기는 분석용으로만 보관한다.
2. `neutral.py`가 얼굴과 머리, 옷의 영역을 측정한다. 어깨 중심과 몸통 기울기를 얼굴과 따로 추정한다. 눈과 어깨 높이가 각각 수평인 정면 골격에 얼굴, 목, 팔, 옷을 배치한다. 원본에서 보이지 않는 정보는 추정한다.
3. 눈의 높이와 홍채 크기, 턱 윤곽을 바꿔 렌더링하고 정렬된 참조 그림과 가중 색상 오차를 비교한다. 입 모양과 팔 자세는 평가에서 제외한다. 오차는 같은 입력 안에서 후보를 고르는 값이며 캐릭터 유사도 점수로 해석할 수 없다.
4. `motion/neutral.js`가 매 프레임 윤곽, 명암, 옷깃, 리본, 눈, 코, 입, 머리카락을 그린다. 홍채는 눈꺼풀 안에서만 보이고 앞머리는 눈을 크게 뜬 범위 밖에서 움직인다. 장식과 머리의 반사광 일부는 입력 윤곽을 단순화한 벡터를 쓴다. 전신 하체는 기존 절차형 렌더러를 공유한다.
5. 제어 탭의 외형 보정은 자세 제어와 독립적이다. 보정본 HTML 저장은 원래 템플릿과 여섯 개 보정값으로 새 파일을 만든다. 현재 음성, 카메라, 양식 값은 저장하지 않는다.

정면에 가까운 1인 일러스트용이다. 두 눈이 모두 가려졌거나 큰 측면 등으로 기준점이 불확실하면 실패할 수 있다. 한 눈만 확실하면 반대쪽을 참고하고 경고한다. 머리 길이, 장식과 의상은 휴리스틱으로 추정하므로 복잡한 무늬, 안경, 비대칭 머리, 가려진 의상과 손의 정확한 복원은 보장하지 않는다. 원본 자세와 무늬가 더 중요하다면 원본 유지 모드를 사용할 수 있다.

## 로컬 검증

저장소 의존성을 설치한 후 아래 명령을 실행한다.

```bash
cd artifacts/api-server
bash engine/setup.sh
cd engine
export PYTHONPATH="$PWD/../../../.cache/puppet/testlibs:$PWD"
export PYTHONDONTWRITEBYTECODE=1
python3 neutral_test.py
python3 identity_test.py
python3 avatar_test.py
python3 restoration_test.py
node motion_test.mjs
node call_test.mjs
node movie_test.mjs
```

정자세 테스트는 샘플 상반신, 17도 회전한 샘플 얼굴, 같은 팔레트를 이용해 만든 짧은 머리 캐릭터 전신과 빈 입력을 사용한다. 세 입력 각각에서 세 가지 동작에 대해 머리카락과 눈·입 경로의 래스터 교차를 검사한다. 이 범위에서 통과하더라도 모든 그림과 중간 프레임의 무결성을 의미하지 않는다.

## 모델 출처와 고지

- [hysts HRNetV2](https://huggingface.co/hysts/anime-face-detector-hrnetv2) 및 [anime-face-detector](https://github.com/hysts/anime-face-detector)
- [siyeong0 Anime-Face-Segmentation](https://github.com/siyeong0/Anime-Face-Segmentation)

정확한 가중치 리비전과 해시는 `artifacts/api-server/engine/setup.sh`에 있다. 다음은 두 프로젝트의 고지문이다.

```text
MIT License

Copyright (c) 2021 hysts

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


MIT License

Copyright (c) 2025 siyeong

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## 화풍 선택과 저장

정자세 모드에서 `artStyle`을 지정한다. 생략하면 일러스트로 생성한다. 화풍은 얼굴 피팅이 끝난 다음 적용한다. 같은 입력에서 화풍만 바꾸면 얼굴·눈·의상 추정치를 다시 구하지 않아도 된다. 앱에서 생성 전 선택할 수 있으며 내보낸 HTML의 동작 탭에서 실시간으로 전환할 수 있다. 제어 탭에서 보정본 HTML 저장을 누르면 현재 화풍도 함께 저장된다.

| API 값 | 표시 이름 | 표현 방식 |
| --- | --- | --- |
| `atelier` | 일러스트 | 굵기가 달라지는 머릿결, 반사광, 홍채와 속눈썹 |
| `anime` | 일본 애니 | 그라데이션 홍채, 윗눈매와 속눈썹, 머릿결을 따라 끊어지는 반사광과 셀 명암 |
| `cel` | 수채 애니 | 따뜻한 피부색과 간결한 셀 명암 |
| `romance` | 순정만화 | 큰 눈, 보랏빛 하이라이트, 장식에 꽃과 반짝임 |
| `caricature` | 캐리커처 | 과장한 볼과 눈썹, 짧은 턱과 굵은 윤곽 |
| `cat` | 고양이 | 머리 기울기에 반응하는 귀, 세로 동공과 수염 |

같은 페이지의 스크립트에서 `window.IruMotion.style("anime")`로 바꿀 수 있다. 성공하면 true를 반환한다. 등록되지 않은 값은 false를 반환하고 현재 화풍을 유지한다. 이전 파일이나 다른 복원 모드는 이 메서드가 없으므로 지원 여부를 먼저 확인한다.

`neutral_test.py`는 입력 세 가지에 대해 여섯 화풍 각각에서 세 가지 극단적인 자세를 검사한다. `neutral_test.cjs`는 머리와 눈·입 윤곽의 픽셀 교차를 확인한다. 화풍별 주관적 선호도와 캐릭터 인지율은 별도 사용자 평가가 필요하다.

## 정자세의 Three.js 2.5D 옵션

생성 요청에서 `restoration: "neutral"`와 `useThree: true`를 함께 지정한다. 기본값은 꺼짐이다. 서버에서 `pnpm run build`를 실행하면 `engine/setup.sh`가 Three.js와 전용 렌더러를 번들로 만들어 둔다. 선택한 모델만 HTML과 ZIP에 번들과 라이선스를 내장한다. 별도의 생성 AI 호출과 CDN 요청은 없다. 기존 파일은 기존 재생 코드를 유지하므로 새 기능이 필요하면 다시 생성한다.

정자세 벡터 경로를 뒷머리, 의상과 목, 얼굴과 표정, 앞머리와 장식으로 나눈다. 네 표면에 같은 좌표계를 사용하고 목을 기준으로 회전한다. 셰이더가 얼굴과 가슴의 곡률, 앞뒤 머리의 거리, 머리 끝의 지연, 셀 명암과 반사광을 계산한다. 회전과 제스처가 중첩되면 얼굴의 회전량을 부드럽게 제한한다. 카메라 좌우 시점은 ±32도이며 측면이나 후면의 가려진 부분을 복원하지 않는다. 새로운 캐릭터의 원본 특징 추출 정확도는 기존 정자세 분석기에 의존한다.

- `IruMotion.renderer()`로 현재 상태를 읽고 `IruMotion.renderer("three")` 또는 `IruMotion.renderer("flat")`으로 전환한다. 지원되지 않는 전환은 false를 반환한다. 기존 2D 전용 파일에는 이 메서드가 없다.
- `IruMotion.camera({yaw: -24, light: -0.55, depth: 0.82, spring: 0.72})`로 조절한다. 조명은 -1에서 1, 입체감과 머릿결은 0에서 1이다. 보정본에는 화풍과 추가 옵션을 저장하고 녹화에는 프레임별 카메라 설정을 포함한다.
- WebGL 2가 없거나 셰이더 오류 또는 컨텍스트 손실이 발생하면 기존 2D 재생 경로를 사용한다. 브라우저에서 새로 열면 WebGL 2를 다시 확인한다.
- 빌드 후 `neutral_test.py`로 선택 여부에 따른 번들 포함과 원본 미포함을 검사한다. 브라우저에서 화풍, 좌우 시점, 표정, 보정본 저장과 재실행, 통화 출력창 및 WebGL 비활성 환경을 함께 확인한다.

개발 환경에 Playwright와 Chromium이 있으면 `node artifacts/api-server/engine/three_test.cjs /path/to/index.html`로 내보낸 2.5D 파일을 검사할 수 있다. 브라우저 경로는 `CHROMIUM_PATH`로 지정할 수 있다. 네트워크를 끄고 여섯 화풍의 좌우 렌더링 결과가 비어 있거나 중복되는지, 모드 전환과 WebGL 미지원 시 2D 재생이 작동하는지 확인한다.
